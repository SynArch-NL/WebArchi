// @vitest-environment happy-dom

// The edits of the touch shell's view (#171): the canvas's and the selection's menus for an editor
// and for a reader, the picker from `Add…`, and the message after an edit that offers "Undo".

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { OperationRequest, OperationResult } from '@webarchi/app-api-client';
import { delay, http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../src/App.tsx';
import { recentTypes } from '../src/touch/newEntries.ts';
import { LabelEditor } from '../src/views/LabelEditor.tsx';
import { resetShell, switchShell } from '../src/shells/shell.ts';
import { FakeEventSource } from './fakeEventSource.ts';
import * as fixtures from './fixtures/archisurance.ts';
import * as recorded from './fixtures/operations.ts';
import { gate } from './gate.ts';
import { useLayoutHeight } from './layoutHeight.ts';
import { readsSettled, renderWithProviders, server, useFixtureServer } from './render.tsx';

const LAYERED = '4056';
const MODEL = fixtures.MODEL_ID;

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

const withRole = (role: 'reader' | 'editor') => {
  server.use(
    http.get(`*/api/models/${MODEL}`, () =>
      HttpResponse.json({ ...fixtures.model, access: { role, manage: false } }),
    ),
  );
};

/** Shows the Layered View in the touch shell, and answers with its engine's SVG. */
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

/** The point of the window on a figure's label, through the viewport of the view. */
function onFigure(svg: SVGSVGElement, text: string) {
  const figure = [...svg.querySelectorAll(':scope > g > g:first-child > g')].find(
    (node) => node.textContent === text,
  );
  const place = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(figure?.getAttribute('transform') ?? '');
  const viewport = /translate\(([-\d.e]+),([-\d.e]+)\) scale\(([-\d.e]+)\)/.exec(
    svg.querySelector(':scope > g')?.getAttribute('transform') ?? '',
  );
  const [dx, dy, k] = [1, 2, 3].map((index) => Number(viewport?.[index] ?? (index === 3 ? 1 : 0)));
  const model = { x: Number(place?.[1] ?? 0) + 20, y: Number(place?.[2] ?? 0) + 8 };
  return { clientX: model.x * (k ?? 1) + (dx ?? 0), clientY: model.y * (k ?? 1) + (dy ?? 0) };
}

/** The inverse that the app-api answers for the delete of Client's figure from the view. */
const RESTORE_CLIENT: OperationResult['inverse'] = {
  type: 'restore',
  targets: [{ kind: 'component', id: '4071' }],
  objects: [
    {
      container: { kind: 'component', id: '4065' },
      position: 1,
      object: { eClass: 'DiagramModelArchimateObject', id: '4071', archimateElement: '1337' },
    },
  ],
  targetPositions: {},
};

const itemsOf = (menu: HTMLElement) =>
  within(menu)
    .getAllByRole('menuitem')
    .map((item) => item.textContent);

describe("the touch shell's edits", () => {
  it("offers an editor the canvas's edits, and opens the picker from Add…", async () => {
    withRole('editor');
    // The picker's search of the elements, answered with the recorded business actors.
    server.use(
      http.get('*/api/models/:modelId/search', () =>
        HttpResponse.json(fixtures.searches['types=BusinessActor']),
      ),
    );
    const svg = await showLayered();
    // Above and left of every figure: the background.
    rightClick(svg, { clientX: 1, clientY: 1 });
    const menu = await screen.findByRole('menu', { name: 'The view' });
    expect(itemsOf(menu)).toEqual([
      'Add…',
      'Paste',
      'Paste Special…',
      'Select Several',
      'Select All',
      'Fit',
      'Zoom…',
      'View Properties',
      'Show in Model',
      'Find/Replace…',
      'Connection Router…',
      'Grid and Snapping…',
      'Export View As SVG',
      'Export View As PNG (100%)',
      'Export View As PNG (200%)',
      'Copy As Image',
    ]);
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Add…' }));
    const picker = await screen.findByRole('dialog', { name: 'Add to View' });
    // Without a name, the types to create come first.
    expect(within(picker).getByRole('heading', { name: 'New' })).toBeTruthy();
    // A name typed: the elements of the model with it first, then the types to create it as.
    fireEvent.change(within(picker).getByRole('searchbox'), { target: { value: 'Client' } });
    expect(await within(picker).findByRole('heading', { name: 'In this model' })).toBeTruthy();
    expect(
      await within(picker).findByRole('button', { name: 'Client, Business Actor, in this view' }),
    ).toBeTruthy();
    expect(within(picker).getAllByRole('button', { name: /^"Client" as / })).toHaveLength(3);
  });

  it('offers a reader no edits', async () => {
    withRole('reader');
    const svg = await showLayered();
    rightClick(svg, { clientX: 1, clientY: 1 });
    const menu = await screen.findByRole('menu', { name: 'The view' });
    // A reader reads the view's properties, sets the grid of the browser, and exports the view.
    expect(itemsOf(menu)).toEqual([
      'Select All',
      'Fit',
      'Zoom…',
      'View Properties',
      'Show in Model',
      'Find/Replace…',
      'Grid and Snapping…',
      'Export View As SVG',
      'Export View As PNG (100%)',
      'Export View As PNG (200%)',
      'Copy As Image',
    ]);
    fireEvent.keyDown(menu, { key: 'Escape' });
    rightClick(svg, onFigure(svg, 'Client'));
    const own = await screen.findByRole('menu', { name: 'Client' });
    expect(itemsOf(own)).toEqual([
      'Details',
      'Copy',
      'Select Objects of Same Type',
      'Show in Model',
    ]);
  });

  it('deletes from the view by the menu, and offers to undo it', async () => {
    withRole('editor');
    const sent: OperationRequest[] = [];
    const inverse = RESTORE_CLIENT;
    server.use(
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        sent.push((await request.json()) as OperationRequest);
        const answer: OperationResult = {
          dryRun: false,
          changed: true,
          valid: true,
          violations: [],
          versions: [{ target: { kind: 'view', id: LAYERED }, version: `v${String(sent.length)}` }],
          inverse,
        };
        return HttpResponse.json(answer);
      }),
    );
    const svg = await showLayered();
    rightClick(svg, onFigure(svg, 'Client'));
    const menu = await screen.findByRole('menu', { name: 'Client' });
    expect(itemsOf(menu)).toEqual([
      'Rename',
      'Add…',
      'Style',
      'Details',
      'Connect…',
      'Cut',
      'Copy',
      'Select Several',
      'Select Objects of Same Type',
      'Show in Model',
      'Generate View For…',
      'Order…',
      'Default Size',
      'Copy Style',
      'Paste Style',
      'Delete from View',
      'Delete from Model',
    ]);
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Delete from View' }));
    const undo = await screen.findByRole('button', { name: 'Undo' });
    expect(sent[0]?.operation).toMatchObject({ type: 'delete' });
    expect(undo.closest('[role="status"]')?.textContent).toContain('Delete from View');
    fireEvent.click(undo);
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    expect(sent[1]?.operation).toEqual(inverse);
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    });
  });

  it('renames a figure at the version that a change by someone else left, when the next selection takes the details sheet from it (#582)', async () => {
    withRole('editor');
    const sent: OperationRequest[] = [];
    // Someone else changes the documentation of Client once the details sheet read it.
    const client = fixtures.concepts['1337'];
    const asked = { count: 0 };
    let version = 'v-before';
    const read = gate();
    server.use(
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        sent.push((await request.json()) as OperationRequest);
        return HttpResponse.json({ dryRun: false, changed: true, valid: true, violations: [] });
      }),
      http.get(`*/api/models/${MODEL}/concepts/1337`, async () => {
        asked.count += 1;
        const answer = { ...client, version };
        if (version !== 'v-before') {
          await read.passed;
        }
        return HttpResponse.json(answer);
      }),
    );
    const svg = await showLayered();
    // The menu selects Client, which the details sheet then reads, and reads again.
    rightClick(svg, onFigure(svg, 'Client'));
    const menu = await screen.findByRole('menu', { name: 'Client' });
    await waitFor(() => {
      expect(asked.count).toBeGreaterThan(0);
    });
    await readsSettled();
    const before = asked.count;
    version = 'v-after';
    FakeEventSource.opened.at(-1)?.emit('change', {
      lastChange: { ...recorded.renameResult.lastChange, operation: 'setDocumentation' },
      operations: ['setDocumentation'],
    });
    await waitFor(() => {
      expect(asked.count).toBe(before + 1);
    });
    // The rename waits for that read, for the version that it expects, and the click on another
    // figure, whose details the sheet then shows, cancels it.
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Rename' }));
    const editor = await screen.findByRole('textbox', { name: 'Label' });
    fireEvent.change(editor, { target: { value: 'Customer' } });
    fireEvent.keyDown(editor, { key: 'Enter' });
    const at = { bubbles: true, button: 0, pointerId: 1, ...onFigure(svg, 'Insurant') };
    act(() => {
      svg.dispatchEvent(new PointerEvent('pointerdown', { ...at, pointerType: 'mouse' }));
      svg.dispatchEvent(new PointerEvent('pointerup', { ...at, pointerType: 'mouse' }));
    });
    read.open();
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toMatchObject({
      type: 'rename',
      name: 'Customer',
      expected: 'v-after',
    });
    // The cancelled read, and the one after it.
    expect(asked.count).toBe(before + 2);
  });

  /**
   * Deletes Client from the view by the menu, and answers its undo with the given answers in turn
   * (#487); each answer after them is the stored undo.
   */
  async function deleteThenUndo(...refusals: Response[]) {
    withRole('editor');
    const sent: OperationRequest[] = [];
    const inverse = RESTORE_CLIENT;
    server.use(
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        sent.push((await request.json()) as OperationRequest);
        const refusal = sent.length > 1 ? refusals.shift() : undefined;
        if (refusal !== undefined) {
          return refusal;
        }
        const answer: OperationResult = {
          dryRun: false,
          changed: true,
          valid: true,
          violations: [],
          versions: [{ target: { kind: 'view', id: LAYERED }, version: `v${String(sent.length)}` }],
          inverse,
        };
        return HttpResponse.json(answer);
      }),
    );
    const svg = await showLayered();
    rightClick(svg, onFigure(svg, 'Client'));
    const menu = await screen.findByRole('menu', { name: 'Client' });
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Delete from View' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    return { sent, inverse };
  }

  it('keeps an undo refused as busy in the history, says to try again, and undoes it then (#487)', async () => {
    const { sent, inverse } = await deleteThenUndo(
      HttpResponse.json(
        {
          code: 'FileReadBusy',
          message: 'The file was not read: 4 other files wait for their reading. Send it again',
        },
        { status: 503 },
      ),
    );
    const notice = await screen.findByRole('alert');
    expect(notice.textContent).toContain(
      'Undo Delete from View was not possible now: The file was not read: 4 other files wait ' +
        'for their reading. Send it again. It stays in the undo history; try again.',
    );
    const undo = screen.getByRole('button', { name: 'Undo Delete from View' });
    expect(undo).toHaveProperty('disabled', false);
    fireEvent.click(undo);
    await waitFor(() => {
      expect(sent).toHaveLength(3);
    });
    expect(sent[2]?.operation).toEqual(inverse);
    expect(await screen.findByRole('button', { name: 'Nothing to undo' })).toHaveProperty(
      'disabled',
      true,
    );
  });

  it('keeps an undo refused by a timeout for one more try, and drops it when that times out too (#487)', async () => {
    const timeout = () =>
      HttpResponse.json(
        {
          code: 'ValidationTimeout',
          message:
            'The storage did not finish validating the dataset with the change in time; try again later',
        },
        { status: 503 },
      );
    const { sent } = await deleteThenUndo(timeout(), timeout());
    const notice = await screen.findByRole('alert');
    expect(notice.textContent).toContain(
      'Undo Delete from View was not possible now: The storage did not finish validating the ' +
        'dataset with the change in time; try again later. It stays in the undo history for one ' +
        'more try.',
    );
    const undo = screen.getByRole('button', { name: 'Undo Delete from View' });
    expect(undo).toHaveProperty('disabled', false);
    fireEvent.click(undo);
    await waitFor(() => {
      expect(sent).toHaveLength(3);
    });
    await waitFor(() => {
      expect(
        screen
          .getAllByRole('alert')
          .some((alert) =>
            alert.textContent.includes(
              'Undo Delete from View was not possible, so it has left the undo history',
            ),
          ),
      ).toBe(true);
    });
    expect(screen.getByRole('button', { name: 'Nothing to undo' })).toHaveProperty(
      'disabled',
      true,
    );
  });

  it('keeps an undo refused because the storage takes no changes, without asking to try again (#487)', async () => {
    await deleteThenUndo(
      HttpResponse.json(
        {
          code: 'WritesDisabled',
          message:
            'The storage takes no changes from this installation now; its administrator finds the reason in the log',
        },
        { status: 503 },
      ),
    );
    const notice = await screen.findByRole('alert');
    expect(notice.textContent).toContain(
      'Undo Delete from View was not possible now: The storage takes no changes from this ' +
        'installation now; its administrator finds the reason in the log. It stays in the undo ' +
        'history until the storage takes changes again.',
    );
    expect(notice.textContent).not.toContain('try again');
    expect(screen.getByRole('button', { name: 'Undo Delete from View' })).toHaveProperty(
      'disabled',
      false,
    );
  });

  it('drops an undo refused as changed from the history, as before (#487)', async () => {
    await deleteThenUndo(
      HttpResponse.json(
        { code: 'ConflictingChange', message: 'changed', conflicts: [] },
        { status: 409 },
      ),
    );
    const notice = await screen.findByRole('alert');
    expect(notice.textContent).toContain(
      'Undo Delete from View was not possible, so it has left the undo history',
    );
    expect(screen.getByRole('button', { name: 'Nothing to undo' })).toHaveProperty(
      'disabled',
      true,
    );
  });

  it("reads the next matches of the model's search at the end of them (#183)", async () => {
    withRole('editor');
    const answer = fixtures.searches['types=BusinessActor'];
    const [first, second] = answer?.matches ?? [];
    if (answer === undefined || first === undefined || second === undefined) {
      throw new Error('No recorded business actors');
    }
    const asked: string[] = [];
    server.use(
      http.get('*/api/models/:modelId/search', ({ request }) => {
        const query = new URL(request.url).searchParams;
        asked.push(query.toString());
        // More elements than one answer holds; a name typed finds eleven in two answers: the
        // first holds only a folder, which the picker leaves out, and the second ten actors,
        // more than the picker shows at first.
        if (!query.has('text')) {
          return HttpResponse.json({ ...answer, matches: [first], total: 6001 });
        }
        if (query.get('offset') !== '1') {
          return HttpResponse.json({
            ...answer,
            matches: [{ ...first, id: 'id-far-folder', kind: 'folder', label: 'Far Folder' }],
            total: 11,
          });
        }
        return HttpResponse.json({
          ...answer,
          matches: Array.from({ length: 10 }, (_, index) => ({
            ...(index % 2 === 0 ? first : second),
            id: `id-far-${String(index)}`,
            label: `Far ${String(index)}`,
          })),
          total: 11,
        });
      }),
    );
    const svg = await showLayered();
    rightClick(svg, { clientX: 1, clientY: 1 });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Add…' }));
    const picker = await screen.findByRole('dialog', { name: 'Add to View' });
    fireEvent.change(within(picker).getByRole('searchbox'), { target: { value: 'far' } });
    expect(
      await within(picker).findByText(
        'The first 1 of 11 elements are shown; type a name, or read more at the end.',
      ),
    ).toBeTruthy();
    // No match of those read is an element, but more can be read: no "No element matches."
    expect(within(picker).queryByText('No element matches.')).toBeNull();
    fireEvent.click(within(picker).getByRole('button', { name: 'More matches (10)' }));
    // All ten, not the first eight behind "Show all".
    expect(await within(picker).findByRole('button', { name: /^Far 9, / })).toBeTruthy();
    expect(within(picker).getAllByRole('button', { name: /^Far \d, / })).toHaveLength(10);
    expect(within(picker).queryByRole('button', { name: /^Show all \d+ matches/ })).toBeNull();
    expect(asked.some((query) => /^text=far&.*&offset=1$/.test(query))).toBe(true);
    expect(within(picker).queryByRole('button', { name: /^More matches/ })).toBeNull();
  });

  it('returns to the search after a choice of layer by the mouse (#227, #262)', async () => {
    withRole('editor');
    server.use(
      http.get('*/api/models/:modelId/search', () =>
        HttpResponse.json(fixtures.searches['types=BusinessActor']),
      ),
    );
    const svg = await showLayered();
    rightClick(svg, { clientX: 1, clientY: 1 });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Add…' }));
    const picker = await screen.findByRole('dialog', { name: 'Add to View' });
    const search = within(picker).getByRole('searchbox');
    fireEvent.click(within(picker).getByRole('button', { name: /Layers/ }));
    act(() => {
      fireEvent.click(screen.getByRole('option', { name: 'Business' }));
    });
    // The return waits a task, and leaves a field that took the focus meanwhile, which the rule's
    // own tests prove (focusMoves.test.ts): here React Aria's list gives the focus back itself,
    // a frame later, so a test of the picker cannot tell the two apart.
    await waitFor(() => {
      expect(document.activeElement).toBe(search);
    });
  });

  it('names a new element without what a name cannot hold, and remembers its type', async () => {
    withRole('editor');
    const sent: OperationRequest[] = [];
    server.use(
      http.get('*/api/models/:modelId/search', () =>
        HttpResponse.json(fixtures.searches['types=BusinessActor']),
      ),
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        sent.push((await request.json()) as OperationRequest);
        return HttpResponse.json({
          dryRun: false,
          changed: true,
          valid: true,
          violations: [],
          versions: [{ target: { kind: 'view', id: LAYERED }, version: 'v2' }],
          inverse: { type: 'delete', targets: [] },
        });
      }),
    );
    const svg = await showLayered();
    rightClick(svg, { clientX: 1, clientY: 1 });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Add…' }));
    const picker = await screen.findByRole('dialog', { name: 'Add to View' });
    fireEvent.change(within(picker).getByRole('searchbox'), {
      target: { value: 'Broker\u0001 Inc' },
    });
    fireEvent.click(await within(picker).findByRole('button', { name: 'Show all types' }));
    const actor = (await within(picker).findAllByRole('button', { name: /as Business Actor$/ }))[0];
    if (actor === undefined) {
      throw new Error('No row of a business actor');
    }
    fireEvent.click(actor);
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toMatchObject({
      type: 'compound',
      operations: expect.arrayContaining([
        expect.objectContaining({
          type: 'createElement',
          elementType: 'BusinessActor',
          name: 'Broker Inc',
        }),
      ]) as unknown,
    });
    expect(recentTypes()).toEqual(['type:BusinessActor']);
  });

  it("says when the model's folders are still read, and remembers no type", async () => {
    withRole('editor');
    server.use(
      http.get('*/api/models/:modelId/search', () =>
        HttpResponse.json(fixtures.searches['types=BusinessActor']),
      ),
      http.get(`*/api/models/${MODEL}/tree`, async () => {
        await delay('infinite');
        return HttpResponse.json({});
      }),
    );
    const svg = await showLayered();
    rightClick(svg, { clientX: 1, clientY: 1 });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Add…' }));
    const picker = await screen.findByRole('dialog', { name: 'Add to View' });
    fireEvent.click(await within(picker).findByRole('button', { name: 'Location' }));
    expect(
      await screen.findByText(
        'The element was not created: the model is still being read. Try again.',
      ),
    ).toBeTruthy();
    expect(recentTypes()).toEqual([]);
  });

  it('creates nothing in a view that takes no change, and remembers no type', async () => {
    withRole('editor');
    const sent: OperationRequest[] = [];
    let failed = false;
    server.use(
      http.get('*/api/models/:modelId/search', () =>
        HttpResponse.json(fixtures.searches['types=BusinessActor']),
      ),
      // An edit whose answer is lost: its outcome is not known, and the view takes no change
      // until a read after it is shown, which never comes here.
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        sent.push((await request.json()) as OperationRequest);
        failed = true;
        return HttpResponse.error();
      }),
      http.get(`*/api/models/${MODEL}/views/${LAYERED}`, async () => {
        if (failed) {
          await delay('infinite');
        }
        return undefined;
      }),
    );
    const svg = await showLayered();
    rightClick(svg, onFigure(svg, 'Client'));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete from View' }));
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(await screen.findByText(/^Whether Delete from View was done is not known/)).toBeTruthy();
    rightClick(svg, { clientX: 1, clientY: 1 });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Add…' }));
    const picker = await screen.findByRole('dialog', { name: 'Add to View' });
    fireEvent.click(await within(picker).findByRole('button', { name: 'Location' }));
    expect(await screen.findByText(/^The view is being read again after an edit/)).toBeTruthy();
    expect(screen.queryByText(/^The element was not created/)).toBeNull();
    expect(sent).toHaveLength(1);
    expect(recentTypes()).toEqual([]);
  });

  it('moves the action bar with the stage when its size changes', async () => {
    withRole('editor');
    // The observers of sizes that the view makes, called by the test as a turned device would.
    const resized: ((entries: readonly unknown[]) => void)[] = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: (entries: readonly unknown[]) => void) {
          resized.push(callback);
        }
        observe() {
          return undefined;
        }
        unobserve() {
          return undefined;
        }
        disconnect() {
          return undefined;
        }
      },
    );
    const svg = await showLayered();
    rightClick(svg, onFigure(svg, 'Client'));
    const menu = await screen.findByRole('menu', { name: 'Client' });
    fireEvent.keyDown(menu, { key: 'Escape' });
    const bar = await screen.findByRole('toolbar', { name: 'Actions of Client' });
    // happy-dom lays nothing out: a stage of no width keeps the bar's middle at 0.
    expect(bar.style.left).toBe('0px');
    // The view's host holds the diagram's own element, which holds the SVG element (#267).
    const host = svg.parentElement?.parentElement;
    if (host === null || host === undefined) {
      throw new Error('No host of the view');
    }
    Object.defineProperty(host, 'clientWidth', { configurable: true, get: () => 800 });
    act(() => {
      // React Aria observes sizes too; without entries, its observers do nothing.
      for (const callback of resized) {
        callback([]);
      }
    });
    await waitFor(() => {
      expect(screen.getByRole('toolbar', { name: 'Actions of Client' }).style.left).not.toBe('0px');
    });
  });

  it("keeps the browser's own menu away from a finger's long press until just after its release", async () => {
    withRole('editor');
    const svg = await showLayered();
    const at = onFigure(svg, 'Client');
    const finger = (type: string) => {
      act(() => {
        svg.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            button: 0,
            pointerId: 7,
            pointerType: 'touch',
            ...at,
          }),
        );
      });
    };
    /** Whether the browser's context menu would show, for one that lands outside the view. */
    const browserMenuShows = () =>
      document.body.dispatchEvent(
        new MouseEvent('contextmenu', { bubbles: true, cancelable: true }),
      );
    finger('pointerdown');
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 650));
    });
    expect(await screen.findByRole('menu', { name: 'Client' })).toBeTruthy();
    // Firefox's menu of the long press lands on the view's menu, outside the view.
    expect(browserMenuShows()).toBe(false);
    finger('pointerup');
    expect(browserMenuShows()).toBe(false);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 500));
    });
    expect(browserMenuShows()).toBe(true);
  });

  it('lets the expanded details sheet cover the bottom below 1024 px, without the bar over it', async () => {
    withRole('editor');
    const happy = (
      window as unknown as {
        happyDOM: { setViewport: (viewport: { width: number; height: number }) => void };
      }
    ).happyDOM;
    happy.setViewport({ width: 500, height: 900 });
    try {
      const svg = await showLayered();
      rightClick(svg, onFigure(svg, 'Client'));
      fireEvent.keyDown(await screen.findByRole('menu', { name: 'Client' }), { key: 'Escape' });
      const bar = await screen.findByRole('toolbar', { name: 'Actions of Client' });
      const sheet = screen.getByRole('complementary', { name: 'Details' });
      // `Details` of the bar expands the sheet, which takes the focus from the bar that gives way.
      fireEvent.click(within(bar).getByRole('button', { name: 'Details' }));
      await waitFor(() => {
        expect(screen.queryByRole('toolbar', { name: 'Actions of Client' })).toBeNull();
      });
      await waitFor(() => {
        expect(document.activeElement).toBe(
          within(sheet).getByRole('button', { name: 'Hide the details' }),
        );
      });
      expect(screen.queryByRole('button', { name: 'Fit' })).toBeNull();
      fireEvent.click(within(sheet).getByRole('button', { name: 'Hide the details' }));
      expect(await screen.findByRole('toolbar', { name: 'Actions of Client' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Fit' })).toBeTruthy();
    } finally {
      happy.setViewport({ width: 1024, height: 768 });
    }
  });

  it("leaves the focus in a field that took it before the sheet's head could (#262)", async () => {
    withRole('editor');
    const happy = (
      window as unknown as {
        happyDOM: { setViewport: (viewport: { width: number; height: number }) => void };
      }
    ).happyDOM;
    happy.setViewport({ width: 500, height: 900 });
    const frames: FrameRequestCallback[] = [];
    try {
      const svg = await showLayered();
      rightClick(svg, onFigure(svg, 'Client'));
      fireEvent.keyDown(await screen.findByRole('menu', { name: 'Client' }), { key: 'Escape' });
      const bar = await screen.findByRole('toolbar', { name: 'Actions of Client' });
      const sheet = screen.getByRole('complementary', { name: 'Details' });
      // The folded sheet holds its read details, hidden.
      const name = await within(sheet).findByRole('textbox', { name: 'Name', hidden: true });
      // The frame after `Details` waits here, while a field takes the focus, as a quick typist or
      // a test does before it.
      const frame = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
        frames.push(callback);
        return frames.length;
      });
      try {
        fireEvent.click(within(bar).getByRole('button', { name: 'Details' }));
        act(() => {
          name.focus();
        });
      } finally {
        frame.mockRestore();
      }
      act(() => {
        for (const callback of frames.splice(0)) {
          callback(performance.now());
        }
      });
      expect(document.activeElement).toBe(name);
      expect(within(sheet).getByRole('button', { name: 'Hide the details' })).toBeTruthy();
    } finally {
      happy.setViewport({ width: 1024, height: 768 });
    }
  });

  it('holds the message after an edit under the covering sheet, and shows it when it folds', async () => {
    withRole('editor');
    server.use(
      http.post('*/api/models/:modelId/operations', () =>
        HttpResponse.json({
          dryRun: false,
          changed: true,
          valid: true,
          violations: [],
          versions: [{ target: { kind: 'view', id: LAYERED }, version: 'v2' }],
          inverse: RESTORE_CLIENT,
        }),
      ),
    );
    const happy = (
      window as unknown as {
        happyDOM: { setViewport: (viewport: { width: number; height: number }) => void };
      }
    ).happyDOM;
    happy.setViewport({ width: 500, height: 900 });
    try {
      const svg = await showLayered();
      rightClick(svg, onFigure(svg, 'Client'));
      fireEvent.keyDown(await screen.findByRole('menu', { name: 'Client' }), { key: 'Escape' });
      const sheet = screen.getByRole('complementary', { name: 'Details' });
      fireEvent.click(within(sheet).getByRole('button', { name: 'Show the details' }));
      rightClick(svg, onFigure(svg, 'Client'));
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete from View' }));
      // The edit is made, and its message waits under the sheet.
      expect(await screen.findByRole('button', { name: /^Undo / })).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
      fireEvent.click(within(sheet).getByRole('button', { name: 'Hide the details' }));
      expect(await screen.findByRole('button', { name: 'Undo' })).toBeTruthy();
    } finally {
      happy.setViewport({ width: 1024, height: 768 });
    }
  });

  it('keeps the message after an edit when the view is left within its time', async () => {
    withRole('editor');
    server.use(
      http.post('*/api/models/:modelId/operations', () =>
        HttpResponse.json({
          dryRun: false,
          changed: true,
          valid: true,
          violations: [],
          versions: [{ target: { kind: 'view', id: LAYERED }, version: 'v2' }],
          inverse: RESTORE_CLIENT,
        }),
      ),
    );
    const svg = await showLayered();
    rightClick(svg, onFigure(svg, 'Client'));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete from View' }));
    expect(await screen.findByRole('button', { name: 'Undo' })).toBeTruthy();
    // The open model's message outlives the view, here to the screen without one, whose picker
    // opens over it.
    act(() => {
      window.location.hash = `#/models/${MODEL}`;
    });
    expect(await screen.findByRole('dialog', { name: 'Views' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Undo', hidden: true })).toBeTruthy();
  });

  it('keeps the bar beside the details panel from 1024 px', async () => {
    withRole('editor');
    const svg = await showLayered();
    rightClick(svg, onFigure(svg, 'Client'));
    fireEvent.keyDown(await screen.findByRole('menu', { name: 'Client' }), { key: 'Escape' });
    const sheet = screen.getByRole('complementary', { name: 'Details' });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Show the details' }));
    expect(await screen.findByRole('toolbar', { name: 'Actions of Client' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Fit' })).toBeTruthy();
  });

  it("offers a reader's several selected objects the reads alone: Copy and the same type", async () => {
    withRole('reader');
    const svg = await showLayered();
    rightClick(svg, { clientX: 1, clientY: 1 });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Select All' }));
    await waitFor(() => {
      expect(screen.queryByRole('menu')).toBeNull();
    });
    const bar = await screen.findByRole('toolbar', { name: /^Actions of \d+ selected objects$/ });
    expect(
      within(bar)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['⋯']);
    rightClick(svg, onFigure(svg, 'Client'));
    const menu = await screen.findByRole('menu', { name: /^Actions of \d+ selected objects$/ });
    expect(itemsOf(menu)).toEqual(['Copy', 'Select Objects of Same Type', 'Show in Model']);
  });
});

describe('back in the touch shell (#220)', () => {
  /** The browser's back, with its `popstate` once the move is made. */
  async function back() {
    await act(async () => {
      window.history.back();
      await new Promise((resolve) => {
        setTimeout(resolve, 20);
      });
    });
  }

  /** The operations that the app-api is sent. */
  function operations(): OperationRequest[] {
    const sent: OperationRequest[] = [];
    server.use(
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        sent.push((await request.json()) as OperationRequest);
        return HttpResponse.json({ dryRun: false, changed: true, valid: true, violations: [] });
      }),
    );
    return sent;
  }

  const VIEW = `#/models/${MODEL}/views/${LAYERED}`;

  it('cancels a rename and keeps the view, which the next back leaves', async () => {
    withRole('editor');
    const sent = operations();
    window.location.hash = `#/models/${MODEL}`;
    const svg = await showLayered();
    rightClick(svg, onFigure(svg, 'Client'));
    const menu = await screen.findByRole('menu', { name: 'Client' });
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Rename' }));
    const editor = await screen.findByRole('textbox', { name: 'Label' });
    fireEvent.change(editor, { target: { value: 'Customer' } });

    await back();
    expect(screen.queryByRole('textbox', { name: 'Label' })).toBeNull();
    expect(window.location.hash).toBe(VIEW);
    expect(sent).toEqual([]);

    await back();
    expect(window.location.hash).toBe(`#/models/${MODEL}`);
    expect(sent).toEqual([]);
  });

  it("closes a menu, and a dialog's question without its answer", async () => {
    withRole('editor');
    const sent = operations();
    const svg = await showLayered();
    rightClick(svg, onFigure(svg, 'Client'));
    await screen.findByRole('menu', { name: 'Client' });
    await back();
    expect(screen.queryByRole('menu', { name: 'Client' })).toBeNull();
    expect(window.location.hash).toBe(VIEW);

    rightClick(svg, onFigure(svg, 'Client'));
    const menu = await screen.findByRole('menu', { name: 'Client' });
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Generate View For…' }));
    await screen.findByRole('dialog', { name: /Generate View/ });
    await back();
    expect(screen.queryByRole('dialog', { name: /Generate View/ })).toBeNull();
    expect(window.location.hash).toBe(VIEW);
    expect(sent).toEqual([]);
  });
});

describe('the label editor in place', () => {
  it("grows with the smallest font that the touch shell asks for, and keeps the figure's otherwise", () => {
    const edit = {
      id: 'o',
      kind: 'object' as const,
      target: { kind: 'component' as const, id: 'o' },
      field: 'name' as const,
      text: 'Client',
      value: 'Client',
      multiLine: false,
      bounds: { x: 0, y: 0, width: 120, height: 55 },
      textAlignment: 2,
    };
    const shown = (minFontPixels?: number) => {
      const { container, unmount } = render(
        <LabelEditor
          edit={edit}
          viewport={{ x: 0, y: 0, k: 0.3 }}
          {...(minFontPixels === undefined ? {} : { minFontPixels })}
          onChange={() => undefined}
          onCommit={() => undefined}
          onCancel={() => undefined}
        />,
      );
      const style = container.querySelector('textarea')?.style;
      const size = [style?.width, style?.height, style?.fontSize];
      unmount();
      return size;
    };
    // Archi's default font is 9 points, 12 pixels: 3.6 at a scale of 0.3; 16 is 4.44 times that.
    expect(shown()).toEqual(['40px', '20px', '3.6px']);
    expect(shown(16)).toEqual(['160px', '29.333333px', '16px']);
  });
});
