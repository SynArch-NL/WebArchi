// @vitest-environment happy-dom

// The workbench of a reader (ADR-0016, the slice `model-access`): no palette, no edits in the
// menus, the fields of the Properties panel disabled, and the edit keys refused with a message;
// a view whose engine is read-only (#300): no drag moves, resizes, or adds anything on the screen,
// the selection tool stays, the engine follows a role that changes while the view is open, and
// the Format Painter in hand at such a change takes no press of a reader; no drag from the model
// tree, which a view does not take either, and nothing read for one (#357);
// Save As Template... for an owner only; no edit until the access is read (#328); and the way back to the library when the model can no
// longer be read.

import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { TREE_DRAG_FORMAT } from '@webarchi/editing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../src/App.tsx';
import { useEditingActions } from '../src/editing/EditingContext.tsx';
import { Notices } from '../src/editing/EditingControls.tsx';
import { canEditWith, isOwnerWith } from '../src/model/access.ts';
import { takeLostAccess } from '../src/model/lostAccess.ts';
import { Workbench } from '../src/workbench/Workbench.tsx';
import { useWorkbench, WorkbenchProvider } from '../src/workbench/WorkbenchContext.tsx';
import { FakeEventSource } from './fakeEventSource.ts';
import * as fixtures from './fixtures/archisurance.ts';
import * as recorded from './fixtures/operations.ts';
import { refused } from './mocks/handlers.ts';
import { renderWithProviders, server, useClassicShell, useFixtureServer } from './render.tsx';
import { useLayoutHeight } from './layoutHeight.ts';

useLayoutHeight(4000);
useFixtureServer();
beforeEach(() => {
  window.localStorage.clear();
});
// After the clear above: the classic shell's screens.
useClassicShell();
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.location.hash = '';
  takeLostAccess();
});

const READ_ONLY = 'You may read this model, not change it.';

const withRole = (role: 'reader' | 'editor' | 'owner') => {
  server.use(
    http.get('*/api/models/:modelId', () =>
      HttpResponse.json({ ...fixtures.model, access: { role, manage: role === 'owner' } }),
    ),
  );
};

const row = (title: string) => {
  const found = [...document.querySelectorAll<HTMLElement>('[role="treeitem"]')].find(
    (each) => each.title === title,
  );
  if (found === undefined) {
    throw new Error(`No tree row ${title}`);
  }
  return found;
};

async function openWorkbench() {
  renderWithProviders(<Workbench modelId={fixtures.MODEL_ID} />);
  await waitFor(
    () => {
      expect(row('Layered View')).toBeTruthy();
    },
    { timeout: 5000 },
  );
}

const LAYERED = '4056';
const canvas = () => document.querySelector(`[data-view="${LAYERED}"] svg`);
/** The layers of the drawing: objects, connections, feedback, and the selection. */
const layer = (index: number) => [
  ...(canvas()?.firstElementChild?.children[index]?.children ?? []),
];
/** The figure with this text as it is drawn, with its place. */
const drawn = (text: string) => layer(0).find((node) => node.textContent === text)?.outerHTML;
/** Where the figure with this text is drawn; in happy-dom the view is at (0, 0), not zoomed. */
function placeOf(text: string) {
  const match = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(drawn(text) ?? '');
  if (match === null) {
    throw new Error(`No figure ${text}`);
  }
  return { x: Number(match[1]), y: Number(match[2]) };
}
/** The stored size of the object of the Layered View that shows a concept. */
function sizeOf(conceptId: string) {
  let found: { width: number; height: number } | undefined;
  const visit = (object: Record<string, unknown>) => {
    for (const child of (object.children as Record<string, unknown>[] | undefined) ?? []) {
      if (child.archimateElement === conceptId) {
        found = child.bounds as { width: number; height: number };
      }
      visit(child);
    }
  };
  visit(fixtures.views[LAYERED]?.view ?? {});
  if (found === undefined) {
    throw new Error(`No component shows ${conceptId}`);
  }
  return found;
}
function pointer(type: string, x: number, y: number, init: PointerEventInit = {}) {
  canvas()?.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      button: 0,
      pointerId: 1,
      clientX: x,
      clientY: y,
      ...init,
    }),
  );
}
/** Drags from a point by (dx, dy). */
function drag(from: { x: number; y: number }, dx: number, dy: number) {
  pointer('pointerdown', from.x, from.y);
  pointer('pointermove', from.x + dx, from.y + dy);
  pointer('pointerup', from.x + dx, from.y + dy);
}
/**
 * A drag event with the drag data as given, dispatched as the browser does; testing-library would
 * copy the data into a DataTransfer of its own, read-only. Handed back, to see whether it was taken.
 */
function dispatchDrag(
  target: Element,
  type: string,
  dataTransfer: object,
  init: MouseEventInit = {},
) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, ...init });
  Object.defineProperty(event, 'dataTransfer', { value: dataTransfer });
  target.dispatchEvent(event);
  return event;
}
/** The drag data that the tree's drag start fills, with what it was given. */
function treeTransfer() {
  const data = new Map<string, string>();
  const transfer = {
    get types() {
      return [...data.keys()];
    },
    effectAllowed: 'uninitialized',
    dropEffect: 'none',
    setData: (format: string, value: string) => data.set(format, value),
    getData: (format: string) => data.get(format) ?? '',
    setDragImage: () => undefined,
  };
  return { data, transfer };
}
/** The drag data of a drag of the model's tree, as it reaches a view. */
const viewTransfer = (items: readonly { id: string; kind: string; type: string }[]) => ({
  types: [TREE_DRAG_FORMAT],
  dropEffect: 'move',
  getData: () => JSON.stringify({ modelId: fixtures.MODEL_ID, items }),
});
// Above and left of the view's origin: no object there, so a drop would land in the view itself.
const OUTSIDE = { clientX: -50, clientY: -50 };
/**
 * Records the reads that an edit makes before it sends anything, from now on: those of concepts,
 * which a drop on a view makes (their relationships), and those of versions, which a move in the
 * tree makes first. `stop` ends it and hands them back.
 */
function recordReads() {
  const reads: string[] = [];
  const onStart = ({ request }: { request: Request }) => {
    const path = new URL(request.url).pathname;
    if (request.method === 'GET' && (path.includes('/concepts/') || path.endsWith('/versions'))) {
      reads.push(path);
    }
  };
  server.events.on('request:start', onStart);
  return {
    stop: () => {
      server.events.removeListener('request:start', onStart);
      return reads;
    },
  };
}
/** Gives the work that a gesture started the time to make its reads and edits. */
async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 100));
  });
}
/** A row of the folder Actors of the business layer, which is opened for it. */
async function actorsRow(name: string) {
  const twisty = row('Business').firstElementChild;
  if (twisty === null) {
    throw new Error('The folder has no twisty');
  }
  fireEvent.click(twisty);
  fireEvent.doubleClick(await screen.findByRole('treeitem', { name: 'Actors' }));
  return screen.findByRole('treeitem', { name });
}
/** The title of the properties panel; the hints panel has a heading of its own. */
const heading = () =>
  [...document.querySelectorAll('h2')].find((each) => each.closest('article') === null)
    ?.textContent;
/**
 * Selects a row of the tree as a click does, and waits for its properties: the reads of the
 * selection are done before a test counts the reads of a gesture.
 */
async function selected(found: HTMLElement) {
  fireEvent.click(found);
  await waitFor(() => {
    expect(heading()).toBe(`${found.title} (Business Actor)`);
  });
  await settle();
  return found;
}
/** The Client (1337) of the Layered View, the business actor that the tests drag. */
const CLIENT = '1337';

async function openLayeredView() {
  await openWorkbench();
  fireEvent.click(row('Layered View'));
  fireEvent.doubleClick(row('Layered View'));
  await waitFor(() => {
    expect(layer(0).length).toBeGreaterThan(0);
  });
}

/** Keeps the operations sent, and answers them as the app-api answers a reader. */
function refusedOperations() {
  const sent: unknown[] = [];
  server.use(
    http.post('*/api/models/:modelId/operations', async ({ request }) => {
      sent.push(await request.json());
      return refused(403, 'Forbidden', 'You may not change this model');
    }),
  );
  return sent;
}

function menuItems(): string[] {
  return (
    within(screen.getByRole('menu'))
      .getAllByRole('menuitem')
      // The icon, the label, and the keys: the label is the second span.
      .map((item) => item.children[1]?.textContent ?? '')
  );
}

describe("a reader's workbench", () => {
  it('shows no palette, no edits in the menus, disabled fields, and refuses the edit keys', async () => {
    withRole('reader');
    await openWorkbench();
    fireEvent.click(row('Layered View'));
    fireEvent.doubleClick(row('Layered View'));
    await waitFor(() => {
      expect(document.querySelector('[data-view] svg')).not.toBeNull();
    });
    expect(screen.queryByRole('complementary', { name: 'Palette' })).toBeNull();

    fireEvent.contextMenu(row('Layered View'), { clientX: 20, clientY: 20 });
    const items = menuItems();
    expect(items).toContain('Open View');
    expect(items).toContain('Properties');
    for (const edit of [
      'New',
      'Cut',
      'Paste',
      'Delete',
      'Rename...',
      'Duplicate',
      'Import',
      'Save As Template...',
    ]) {
      expect(items, edit).not.toContain(edit);
    }
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });

    // The Main tab of the selected view: its name cannot be edited.
    const name = await screen.findByRole('textbox', { name: 'Name:' });
    expect(name.closest('fieldset')?.disabled).toBe(true);

    // Delete does nothing but say why.
    fireEvent.keyDown(row('Layered View'), { key: 'Delete' });
    expect((await screen.findByText(READ_ONLY)).textContent).toBe(READ_ONLY);
  }, 30_000);

  it('moves and resizes nothing in a view, by a drag or by the keys', async () => {
    withRole('reader');
    const sent = refusedOperations();
    await openLayeredView();
    const before = placeOf('Client');
    const figure = drawn('Client');
    drag({ x: before.x + 20, y: before.y + 20 }, 30, 10);
    // The object stays where the model has it: the screen shows nothing that is not stored.
    expect(placeOf('Client')).toEqual(before);
    // The press selected it, as it does for an editor.
    await waitFor(() => {
      expect(heading()).toBe('Client (Business Actor)');
    });
    // The handle at its bottom right corner resizes nothing.
    const size = sizeOf(CLIENT);
    drag({ x: before.x + size.width, y: before.y + size.height }, 24, 24);
    expect(drawn('Client')).toBe(figure);
    // The arrow keys move nothing either, and say why.
    const host = document.querySelector<HTMLElement>(`[data-view="${LAYERED}"]`);
    if (host === null) {
      throw new Error('No view');
    }
    fireEvent.keyDown(host, { key: 'ArrowRight' });
    expect(drawn('Client')).toBe(figure);
    expect((await screen.findByText(READ_ONLY)).textContent).toBe(READ_ONLY);
    expect(sent).toEqual([]);
  }, 30_000);

  it('keeps the selection tool in a view, Ctrl and the marquee, and edits no name in place', async () => {
    withRole('reader');
    const sent = refusedOperations();
    await openLayeredView();
    const client = placeOf('Client');
    pointer('pointerdown', client.x + 20, client.y + 20);
    pointer('pointerup', client.x + 20, client.y + 20);
    await waitFor(() => {
      expect(heading()).toBe('Client (Business Actor)');
    });
    // A click on the selected object, on its name or beside it, and a double click there edit no
    // name in place: the double click opens the object, which shows its properties.
    const size = sizeOf(CLIENT);
    for (const point of [
      { x: client.x + 20, y: client.y + 20 },
      { x: client.x + size.width / 2, y: client.y + size.height / 2 },
    ]) {
      pointer('pointerdown', point.x, point.y);
      pointer('pointerup', point.x, point.y);
      canvas()?.dispatchEvent(
        new MouseEvent('dblclick', {
          bubbles: true,
          button: 0,
          clientX: point.x,
          clientY: point.y,
        }),
      );
    }
    expect(screen.queryByRole('textbox', { name: 'Label' })).toBeNull();
    expect(heading()).toBe('Client (Business Actor)');
    // A marquee over the whole view, drawn from its background, selects its objects.
    pointer('pointerdown', -50, -50);
    pointer('pointermove', 5000, 5000);
    pointer('pointerup', 5000, 5000);
    await waitFor(() => {
      expect(heading()).toBe('(Multiple Selection)');
    });
    // A click on the background selects the view; Ctrl adds a second object to the first.
    pointer('pointerdown', -50, -50);
    pointer('pointerup', -50, -50);
    await waitFor(() => {
      expect(heading()).toBe('Layered View');
    });
    const insurer = placeOf('Insurer');
    pointer('pointerdown', client.x + 20, client.y + 20);
    pointer('pointerup', client.x + 20, client.y + 20);
    pointer('pointerdown', insurer.x + 20, insurer.y + 20, { ctrlKey: true });
    pointer('pointerup', insurer.x + 20, insurer.y + 20, { ctrlKey: true });
    await waitFor(() => {
      expect(heading()).toBe('(Multiple Selection)');
    });
    expect(sent).toEqual([]);
  }, 30_000);

  it('starts no drag from the model tree, and a view takes no drop and reads nothing for it (#357)', async () => {
    withRole('reader');
    const sent = refusedOperations();
    await openLayeredView();
    const client = await selected(await actorsRow('Client'));
    const objects = layer(0).length;
    const reads = recordReads();

    // The tree starts no drag: the browser's drag is cancelled, and it carries nothing.
    const carried = treeTransfer();
    expect(dispatchDrag(client, 'dragstart', carried.transfer).defaultPrevented).toBe(true);
    expect([...carried.data.keys()]).toEqual([]);

    // A drag of the model's objects from elsewhere, as another window's tree of this model: the
    // view refuses it, so the browser shows that it drops nothing there, and a drop adds nothing.
    const host = document.querySelector(`[data-view="${LAYERED}"]`);
    if (host === null) {
      throw new Error('No view');
    }
    // Customer (521) is not in the view.
    const customer = viewTransfer([{ id: '521', kind: 'element', type: 'BusinessRole' }]);
    dispatchDrag(host, 'dragover', customer, OUTSIDE);
    expect(customer.dropEffect).toBe('none');
    // A browser that sends the drop all the same reaches a view that takes nothing from it.
    dispatchDrag(host, 'drop', customer, OUTSIDE);
    await settle();
    expect(layer(0)).toHaveLength(objects);
    expect(sent).toEqual([]);
    expect(reads.stop()).toEqual([]);
    // Nothing was tried, so no message says that it was refused.
    expect(screen.queryByText(READ_ONLY)).toBeNull();
  }, 30_000);

  it("moves nothing in the tree by a reader's drag, also when the role changes during the drag (#357)", async () => {
    FakeEventSource.opened.length = 0;
    vi.stubGlobal('EventSource', FakeEventSource);
    withRole('reader');
    const sent = refusedOperations();
    // A move reads the versions of what it moves first, so a drop that moved would be sent.
    server.use(
      http.get('*/api/models/:modelId/versions', () => HttpResponse.json(recorded.versions)),
    );
    await openLayeredView();
    const client = await selected(await actorsRow('Client'));
    // Processes is a folder of the business layer, so it takes Client from Actors.
    const processes = row('Processes');
    const reads = recordReads();

    expect(dispatchDrag(client, 'dragstart', treeTransfer().transfer).defaultPrevented).toBe(true);
    // The drag was cancelled, so a drag that still comes over the tree did not start in it. The
    // tree does not take it (#428): the folder shows no drop target, and the drag resting on it
    // does not open it. (The panel around the tree takes any drag for its own docking, so whether
    // the browser's event was cancelled says nothing about the tree.)
    const readers = treeTransfer().transfer;
    dispatchDrag(processes, 'dragover', readers);
    await settle();
    expect(processes.getAttribute('data-drop-target')).toBeNull();
    // A browser that sends the drop all the same moves nothing.
    expect(dispatchDrag(processes, 'drop', readers).defaultPrevented).toBe(false);
    await settle();
    expect(sent).toEqual([]);
    expect(reads.stop()).toEqual([]);
    expect(processes.getAttribute('aria-expanded')).toBe('false');

    // An editor starts the drag, and is made a reader before the drop: the drop moves nothing.
    withRole('editor');
    FakeEventSource.opened.at(-1)?.emit('access', {});
    await screen.findByRole('complementary', { name: 'Palette' });
    const editors = treeTransfer();
    expect(dispatchDrag(client, 'dragstart', editors.transfer).defaultPrevented).toBe(false);
    expect([...editors.data.keys()]).toEqual([TREE_DRAG_FORMAT]);
    // The drag is over its own row first, and the tree takes it over the folder while the user
    // may edit. It goes on in the same task: a drag that rests on a closed folder opens it after
    // a while (headless-tree's `openOnDropDelay`), so a drag left on the folder while the test
    // waits would open it whenever the wait takes longer than that (#428).
    act(() => {
      dispatchDrag(client, 'dragover', editors.transfer);
      dispatchDrag(processes, 'dragover', editors.transfer);
    });
    expect(processes.getAttribute('data-drop-target')).toBe('true');
    dispatchDrag(client, 'dragover', editors.transfer);
    withRole('reader');
    FakeEventSource.opened.at(-1)?.emit('access', {});
    await waitFor(() => {
      expect(screen.queryByRole('complementary', { name: 'Palette' })).toBeNull();
    });
    const later = recordReads();
    // Back over the folder and dropped there: the drop moves nothing and opens nothing.
    dispatchDrag(processes, 'dragover', editors.transfer);
    expect(dispatchDrag(processes, 'drop', editors.transfer).defaultPrevented).toBe(false);
    await settle();
    expect(sent).toEqual([]);
    expect(later.stop()).toEqual([]);
    expect(processes.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText(READ_ONLY)).toBeNull();
  }, 30_000);

  it('refuses the drop of a drag that the tree took before the role changed, with no drag over it since (#428)', async () => {
    FakeEventSource.opened.length = 0;
    vi.stubGlobal('EventSource', FakeEventSource);
    withRole('editor');
    const sent = refusedOperations();
    // A move reads the versions of what it moves first, so a drop that moved would be sent.
    server.use(
      http.get('*/api/models/:modelId/versions', () => HttpResponse.json(recorded.versions)),
    );
    await openLayeredView();
    await screen.findByRole('complementary', { name: 'Palette' });
    const client = await selected(await actorsRow('Client'));
    // The business layer's own folder takes Client and is open, so the drag resting on it while
    // the role changes opens nothing.
    const business = row('Business');
    const editors = treeTransfer();
    expect(dispatchDrag(client, 'dragstart', editors.transfer).defaultPrevented).toBe(false);
    act(() => {
      dispatchDrag(client, 'dragover', editors.transfer);
      dispatchDrag(business, 'dragover', editors.transfer);
    });
    expect(business.getAttribute('data-drop-target')).toBe('true');
    withRole('reader');
    FakeEventSource.opened.at(-1)?.emit('access', {});
    await waitFor(() => {
      expect(screen.queryByRole('complementary', { name: 'Palette' })).toBeNull();
    });
    const reads = recordReads();
    // The tree still holds the answer that it gave before the change; the drop asks again.
    expect(dispatchDrag(business, 'drop', editors.transfer).defaultPrevented).toBe(false);
    await settle();
    expect(sent).toEqual([]);
    expect(reads.stop()).toEqual([]);
    expect(screen.queryByText(READ_ONLY)).toBeNull();
  }, 30_000);

  it('follows in a view a role that changes while it is open', async () => {
    // Without snapping, so that the drag lands where the pointer went.
    window.localStorage.setItem(
      'webarchi.diagram.grid.v1',
      JSON.stringify({ size: 12, snap: false, visible: false, guides: false }),
    );
    FakeEventSource.opened.length = 0;
    vi.stubGlobal('EventSource', FakeEventSource);
    withRole('reader');
    await openLayeredView();
    const before = placeOf('Client');
    drag({ x: before.x + 20, y: before.y + 20 }, 36, 12);
    expect(placeOf('Client')).toEqual(before);

    // An owner makes the reader an editor: the model's event stream says that the grant changed,
    // the model is read again with its access, and the engine takes the drag (ADR-0019).
    withRole('editor');
    const sent: unknown[] = [];
    server.use(
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        sent.push(await request.json());
        return HttpResponse.json(recorded.renameResult);
      }),
    );
    FakeEventSource.opened.at(-1)?.emit('access', {});
    await screen.findByRole('complementary', { name: 'Palette' });
    drag({ x: before.x + 20, y: before.y + 20 }, 36, 12);
    expect(placeOf('Client')).toEqual({ x: before.x + 36, y: before.y + 12 });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });

    // The view is read again after the edit, which the fixtures answer as it was.
    await waitFor(() => {
      expect(placeOf('Client')).toEqual(before);
    });

    // And a reader again: the engine takes no drag any more.
    withRole('reader');
    FakeEventSource.opened.at(-1)?.emit('access', {});
    await waitFor(() => {
      expect(screen.queryByRole('complementary', { name: 'Palette' })).toBeNull();
    });
    drag({ x: before.x + 20, y: before.y + 20 }, 36, 12);
    expect(placeOf('Client')).toEqual(before);
    expect(sent).toHaveLength(1);
  }, 30_000);

  it('selects with a press when the role becomes reader with the Format Painter in hand', async () => {
    FakeEventSource.opened.length = 0;
    vi.stubGlobal('EventSource', FakeEventSource);
    withRole('editor');
    const sent = refusedOperations();
    await openLayeredView();
    fireEvent.click(await screen.findByRole('button', { name: 'Format Painter (empty)' }));
    const host = document.querySelector<HTMLElement>(`[data-view="${LAYERED}"]`);
    await waitFor(() => {
      expect(host?.style.cursor).not.toBe('');
    });

    // An owner makes the editor a reader. The painter takes an editor's presses before the engine
    // does, and a reader has no palette to put it down: the presses are the engine's now.
    withRole('reader');
    FakeEventSource.opened.at(-1)?.emit('access', {});
    await waitFor(() => {
      expect(screen.queryByRole('complementary', { name: 'Palette' })).toBeNull();
    });
    expect(host?.style.cursor).toBe('');
    const client = placeOf('Client');
    pointer('pointerdown', client.x + 20, client.y + 20);
    pointer('pointerup', client.x + 20, client.y + 20);
    await waitFor(() => {
      expect(heading()).toBe('Client (Business Actor)');
    });
    expect(layer(3).length).toBeGreaterThan(0);

    // An editor again: the painter is in hand as it was, empty, and takes the press, which
    // selects nothing more.
    withRole('editor');
    FakeEventSource.opened.at(-1)?.emit('access', {});
    const painter = await screen.findByRole('button', { name: 'Format Painter (empty)' });
    expect(painter.getAttribute('aria-pressed')).toBe('true');
    const insurer = placeOf('Insurer');
    pointer('pointerdown', insurer.x + 20, insurer.y + 20);
    pointer('pointerup', insurer.x + 20, insurer.y + 20);
    expect(
      (await screen.findByRole('button', { name: 'Format Painter (primed)' })).getAttribute(
        'aria-pressed',
      ),
    ).toBe('true');
    expect(heading()).toBe('Client (Business Actor)');
    // Put down and emptied, for the tests after this one.
    fireEvent.doubleClick(screen.getByRole('button', { name: 'Format Painter (primed)' }));
    expect(sent).toEqual([]);
  }, 30_000);

  it('offers Save As Template... to an owner and not to an editor, who edits', async () => {
    withRole('editor');
    await openWorkbench();
    fireEvent.contextMenu(row('Layered View'), { clientX: 20, clientY: 20 });
    const items = menuItems();
    expect(items).toContain('Delete');
    expect(items).toContain('Rename...');
    expect(items).not.toContain('Save As Template...');
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    cleanup();

    withRole('owner');
    await openWorkbench();
    fireEvent.contextMenu(row('Layered View'), { clientX: 20, clientY: 20 });
    expect(menuItems()).toContain('Save As Template...');
  }, 30_000);

  it('allows nothing until the access is read, and then what the role allows (#328)', async () => {
    expect([canEditWith(undefined), isOwnerWith(undefined)]).toEqual([false, false]);
    // A user of a level that sees the model without a grant on it has no role.
    const none = { role: null, manage: true };
    expect([canEditWith(none), isOwnerWith(none)]).toEqual([false, false]);
    expect(
      (['reader', 'editor', 'owner'] as const).map((role) => {
        const access = { role, manage: false };
        return [canEditWith(access), isOwnerWith(access)];
      }),
    ).toEqual([
      [false, false],
      [true, false],
      [true, true],
    ]);

    // The workbench of a model whose access is not read yet: nothing may be changed, and an edit
    // is not sent but answered with the reason.
    const sent = refusedOperations();
    const Probe = () => {
      const workbench = useWorkbench();
      const editing = useEditingActions();
      return (
        <button
          type="button"
          onClick={() => {
            void editing.run('Rename', {
              type: 'rename',
              target: { kind: 'concept', id: '1337' },
              name: 'x',
              expected: 'v',
            });
          }}
        >
          {`edit: ${String(workbench.canEdit)}, owner: ${String(workbench.isOwner)}`}
        </button>
      );
    };
    renderWithProviders(
      <WorkbenchProvider modelId={fixtures.MODEL_ID} access={undefined}>
        <Probe />
        <Notices />
      </WorkbenchProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'edit: false, owner: false' }));
    expect((await screen.findByText(READ_ONLY)).textContent).toBe(READ_ONLY);
    expect(sent).toEqual([]);
  });

  it('goes back to the library with a message when the model can no longer be read', async () => {
    window.location.hash = `#/models/${fixtures.MODEL_ID}`;
    renderWithProviders(<App />);
    await screen.findByRole('heading', { level: 1, name: 'Archisurance' }, { timeout: 10_000 });
    await waitFor(
      () => {
        expect(row('Business')).toBeTruthy();
      },
      { timeout: 10_000 },
    );
    server.use(
      http.get('*/api/models/:modelId', () =>
        refused(403, 'Forbidden', 'You have no access to this model'),
      ),
      http.get('*/api/models/:modelId/tree/:folderId', () =>
        refused(403, 'Forbidden', 'You have no access to this model'),
      ),
    );
    // A read of a folder meets the refusal, the model is read again, and the way out follows.
    fireEvent.click(row('Business'));
    fireEvent.keyDown(row('Business'), { key: 'ArrowRight' });
    await waitFor(
      () => {
        expect(window.location.hash).toBe('#/');
      },
      { timeout: 10_000 },
    );
    const notice = screen.queryByText('You no longer have access to Archisurance.');
    if (notice === null) {
      // Without a hashchange event in this DOM the library did not render; the mark is there.
      expect(takeLostAccess()).toEqual({ name: 'Archisurance', deleted: false });
    }
  }, 30_000);
});
