// The Layered View of Archisurance in the classic shell, over the view as it is stored
// (`storedView.ts`), with what a user does there: a press, a drag, a choice of the view's menu, an
// Undo, and a Redo. For the tests of a gesture right after an edit that did not come from the view's
// own gestures, such as an Undo (#506, #566, #585).

import type { QueryClient } from '@tanstack/react-query';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Operation } from '@webarchi/app-api-client';
import { TREE_DRAG_FORMAT, treeDragModelFormat } from '@webarchi/editing';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, expect, vi } from 'vitest';

import { FRESH_FOR_MS, queryKeys, relationsQuery } from '../src/api/queries.ts';
import { useEditingActions, type EditingActions } from '../src/editing/EditingContext.tsx';
import { closeExchangeDialog } from '../src/exchange/exchangeDialogs.ts';
import { OpenModel } from '../src/model/OpenModel.tsx';
import { Workbench } from '../src/workbench/Workbench.tsx';
import { FakeEventSource } from './fakeEventSource.ts';
import * as fixtures from './fixtures/archisurance.ts';
import { useLayoutHeight } from './layoutHeight.ts';
import { readsSettled, renderWithProviders, useFixtureServer } from './render.tsx';
import {
  holdStaleReads as holdStaleReadsBy,
  LAYERED,
  storedAndRead as storedAndReadBy,
  storedUnread as storedUnreadBy,
  storedView,
  type StoredView,
} from './storedView.ts';

/** The objects of External Business Services, in their stored order. */
export const [FIRST, SECOND, THIRD] = ['4081', '4079', '4080'] as const;
/** Business processes and internal actors / roles: an object, one that holds four, and another. */
export const PROCESSES = '4082';
export const [BEFORE, HOLDING, AFTER] = ['4094', '4088', '4095'] as const;

/** Sets up the tests of a file for the view: its server, its event stream, and a clean browser. */
export function useLayeredView(): void {
  useLayoutHeight(4000);
  useFixtureServer();
  beforeEach(() => {
    window.localStorage.clear();
    // Without snapping, so that a drag lands where the pointer went.
    window.localStorage.setItem(
      'webarchi.diagram.grid.v1',
      JSON.stringify({ size: 12, snap: false, visible: false, guides: false }),
    );
    FakeEventSource.opened.length = 0;
    vi.stubGlobal('EventSource', FakeEventSource);
  });
  afterEach(() => {
    act(() => {
      closeExchangeDialog();
    });
    cleanup();
    vi.unstubAllGlobals();
  });
}

export const host = () => {
  const found = document.querySelector<HTMLElement>(`[data-view="${LAYERED}"]`);
  if (found === null) {
    throw new Error('No view');
  }
  return found;
};
export const canvas = () => host().querySelector('svg');
export const row = (title: string) => {
  const found = [...document.querySelectorAll<HTMLElement>('[role="treeitem"]')].find(
    (each) => each.title === title,
  );
  if (found === undefined) {
    throw new Error(`No tree row ${title}`);
  }
  return found;
};
/** Opens a folder of the model tree, or a view. */
export const open = async (title: string) => {
  await waitFor(() => {
    expect(row(title)).toBeTruthy();
  });
  fireEvent.click(row(title));
  fireEvent.doubleClick(row(title));
};
/** The objects among `ids` in the order in which the view draws them, the last in front. */
export const drawnOf = (ids: readonly string[]) =>
  [...(canvas()?.querySelectorAll('[data-id]') ?? [])]
    .map((node) => node.getAttribute('data-id') ?? '')
    .filter((id) => ids.includes(id));
export const nextTask = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
export const figure = (id: string) => canvas()?.querySelector(`[data-id="${id}"]`) ?? null;
/** The point well inside an object, where the canvas shows it now: a view may scroll to what it selects. */
export const pointIn = (id: string) => {
  const place = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(
    figure(id)?.getAttribute('transform') ?? '',
  );
  if (place === null) {
    throw new Error(`No figure ${id}`);
  }
  const [, dx = 0, dy = 0, scale = 1] = (
    /translate\(([-\d.e]+),([-\d.e]+)\) scale\(([-\d.e]+)\)/.exec(
      canvas()?.querySelector(':scope > g')?.getAttribute('transform') ?? '',
    ) ?? []
  ).map(Number);
  return {
    clientX: (Number(place[1]) + 12) * scale + dx,
    clientY: (Number(place[2]) + 12) * scale + dy,
  };
};
export const point = (
  type: string,
  at: { clientX: number; clientY: number; shiftKey?: boolean; button?: number },
) => {
  canvas()?.dispatchEvent(
    new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, ...at }),
  );
};
export const click = (id: string) => {
  const at = pointIn(id);
  point('pointerdown', at);
  point('pointerup', at);
  return at;
};
/** Chooses the entry of a path in the view's menu of an object, which it selects. */
export const choose = async (id: string, ...path: readonly [string, RegExp][]) => {
  fireEvent.contextMenu(canvas() ?? host(), click(id));
  for (const [menu, entry] of path) {
    fireEvent.click(
      within(await screen.findByRole('menu', { name: menu })).getByRole('menuitem', {
        name: entry,
      }),
    );
  }
};
export const bringToFront = (id: string) =>
  choose(id, ['View menu', /^Order/], ['Order', /^Bring to Front/]);
export const deleteKeeping = (id: string) => choose(id, ['View menu', /^Delete from View \(keep/]);
/** Chooses Invert Connection Direction of a connection, whose line it presses in the middle. */
export const turnRound = async (connection: string) => {
  const line = canvas()?.querySelector(`[data-id="${connection}"] polyline`);
  const points = line?.getAttribute('points') ?? '';
  const [x = 0, y = 0, toX = 0, toY = 0] = points.split(/[ ,]/).map(Number);
  const at = { clientX: (x + toX) / 2, clientY: (y + toY) / 2 };
  point('pointerdown', at);
  point('pointerup', at);
  fireEvent.contextMenu(canvas() ?? host(), at);
  fireEvent.click(
    within(await screen.findByRole('menu', { name: 'View menu' })).getByRole('menuitem', {
      name: 'Invert Connection Direction',
    }),
  );
};
/** Drags an object over a distance on the canvas. */
export const drag = (id: string, dx: number, dy: number) => {
  const at = pointIn(id);
  const to = { clientX: at.clientX + dx, clientY: at.clientY + dy };
  point('pointerdown', at);
  point('pointermove', to);
  point('pointerup', to);
};
/**
 * Drops an element from the model tree, a relationship by an ID as `r1`, or a view by one as `v1`, in the
 * Layered View unless another is given.
 */
export const drop = (
  id: string,
  at: { clientX: number; clientY: number; ctrlKey?: boolean },
  into = host(),
) => {
  const event = new MouseEvent('drop', { bubbles: true, cancelable: true, ...at });
  const item = /^r\d/.test(id)
    ? { id, kind: 'relationship', type: 'CompositionRelationship' }
    : /^v\d/.test(id)
      ? { id, kind: 'view', type: 'ArchimateDiagramModel' }
      : { id, kind: 'element', type: 'BusinessService' };
  Object.defineProperty(event, 'dataTransfer', {
    value: {
      types: [TREE_DRAG_FORMAT, treeDragModelFormat(fixtures.MODEL_ID)],
      dropEffect: 'move',
      getData: () => JSON.stringify({ modelId: fixtures.MODEL_ID, items: [item] }),
    },
  });
  into.dispatchEvent(event);
};
/** Above and left of the view's origin, where no object is. */
export const OUTSIDE = { clientX: -50, clientY: -50 };
export const undo = () => {
  fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
};
export const redo = () => {
  fireEvent.keyDown(window, { key: 'y', ctrlKey: true });
};

/** The query client of the workbench that `openView` rendered last, and the editing of its model. */
let client: QueryClient;
let editing: EditingActions;
const Editing = () => {
  editing = useEditingActions();
  return null;
};
/** Makes an edit from another place than the Layered View, such as another view (`group`). */
export const editElsewhere = (operation: Operation, group?: string) => {
  void editing.run('An edit', operation, undefined, undefined, group);
};
/** Waits until all that was asked for so far is done, wherever it was, as the snapshot of a copy does. */
export const allSettled = () => editing.allSettled();
/** What the workbench of a test stands in: nothing, unless the test gives it. */
type Around = (workbench: ReactElement) => ReactElement;
/** `openView` without its wait for the reads, for a test that holds one of them. */
export async function openReading(around: Around = (workbench) => workbench): Promise<StoredView> {
  const stored = storedView();
  ({ client } = renderWithProviders(
    around(
      <OpenModel modelId={fixtures.MODEL_ID}>
        <Editing />
        <Workbench modelId={fixtures.MODEL_ID} />
      </OpenModel>,
    ),
  ));
  await open('Layered View');
  await waitFor(() => {
    expect(figure(FIRST)).not.toBeNull();
  });
  FakeEventSource.opened.at(-1)?.emit('hello', { stream: 'S1', lastChange: null });
  return stored;
}
/** The workbench with the Layered View open, over the view as stored; `around` gives what it stands in. */
export async function openView(around?: Around): Promise<StoredView> {
  const stored = await openReading(around);
  await readsSettled();
  return stored;
}
/** Closes the view's tab. */
export const closeView = async () => {
  const tab = [...document.querySelectorAll('.dv-default-tab')].find(
    (each) => each.textContent === 'Layered View',
  );
  fireEvent.click(tab?.querySelector('.dv-default-tab-action') ?? document.body);
  await waitFor(() => {
    expect(document.querySelector(`[data-view="${LAYERED}"]`)).toBeNull();
  });
};
/** Opens the view again, once its tab was closed, and waits until its tab is there. */
export const startOpening = async () => {
  await open('Layered View');
  await waitFor(() => {
    expect(document.querySelector(`[data-view="${LAYERED}"]`)).not.toBeNull();
  });
};
/** Whether the open view is still being read, and shows nothing that a gesture can be made on. */
export const loads = () =>
  canvas() === null &&
  within(
    host().closest<HTMLElement>('[role="tabpanel"], .dv-content-container') ?? document.body,
  ).queryAllByText('Reading the view…', { selector: '[role="status"]' }).length > 0;
/** Opens the view again, and waits until it shows. */
export const openAgain = async () => {
  await startOpening();
  await waitFor(() => {
    expect(figure(FIRST)).not.toBeNull();
  });
  await readsSettled();
};
export const reopenView = async () => {
  await closeView();
  await openAgain();
};
/** What is read stays fresh, as in the app, so that a gesture takes it from the cache. */
export const answersStayFresh = () => {
  client.setDefaultOptions({ queries: { retry: false, staleTime: FRESH_FOR_MS } });
};
/** Has the relationships of concepts read, as a gesture before or a selection does. */
export const relationsRead = async (...conceptIds: readonly string[]) => {
  await Promise.all(conceptIds.map((id) => client.query(relationsQuery(fixtures.MODEL_ID, id))));
};
/** Lets the client forget what it read of the view, as it does a while after the view closed. */
export const forgetRead = () => {
  client.removeQueries({ queryKey: queryKeys.view(fixtures.MODEL_ID, LAYERED) });
};
/** Makes an edit, or undoes one, and waits until the view has read itself after its answer. */
export const storedAndRead = (stored: StoredView, make: () => void | Promise<void>) =>
  storedAndReadBy(client, stored, make);
/** Makes an edit, or undoes one, and waits until it is answered; the reads of it are held. */
export const storedUnread = (stored: StoredView, make: () => void | Promise<void>) =>
  storedUnreadBy(client, stored, make);
/** Holds the reads of the view after an answer or another tab's change. */
export const holdStaleReads = (stored: StoredView) => holdStaleReadsBy(client, stored);
export const types = (stored: StoredView) => stored.sent.map((operation) => operation.type);
/** Where the view draws an object now, if it does. */
export const drawnAt = (id: string) => figure(id)?.getAttribute('transform');
/** The same as it is stored. */
export const storedAt = (stored: StoredView, id: string) => {
  const { x, y } = stored.placeOf(id);
  return `translate(${String(x)} ${String(y)})`;
};
/** Tells of a change that another tab made, by the types of its operations. */
export const tellChange = (...operations: string[]) => {
  FakeEventSource.opened.at(-1)?.emit('change', {
    lastChange: { by: 'someone', at: '2026-12-26T10:00:00.000Z', operation: operations[0] },
    operations,
  });
};
/** Puts a note of the palette in External Business Services. */
export const drawNote = () => {
  fireEvent.click(
    within(screen.getByRole('complementary', { name: 'Palette' })).getByRole('button', {
      name: 'Note',
    }),
  );
  for (const type of ['pointerdown', 'pointerup']) {
    point(type, { clientX: 620, clientY: 230 });
  }
};
/**
 * Selects an object, so that the gesture on it opens no Properties of its own: these read the view as
 * they open, since the tests' query client takes no answer for fresh.
 */
export const select = async (id: string) => {
  click(id);
  await readsSettled();
};
