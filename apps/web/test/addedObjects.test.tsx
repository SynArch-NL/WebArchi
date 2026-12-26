// @vitest-environment happy-dom

// Order ▸ and Delete from View (keep children) right after objects came into a container of the open
// view by another way than the view's own edits (#506): an Undo or a Redo, under way or answered and
// not read yet, an import that updates the view, an edit made before the view was closed and opened
// again, and another tab's change; new objects, and objects of the view that were nested there. And
// when they are made on the view as shown: once the view has read the objects, after a step or an edit
// that brings none or was refused, and after another tab's change that brings none. Each is held to
// what the app-api stores (`storedView.ts`), which is what Archi's list of children holds after the same
// commands (DeleteDiagramObjectCommand and CreateDiagramObjectCommand with ObjectPositionAction and
// DeleteContainerAction). The view's own edits that add objects are tested in `views.test.tsx`
// (#476), and the touch shell in `touchMenus.test.tsx`.

import type { QueryClient } from '@tanstack/react-query';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Operation } from '@webarchi/app-api-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { closeExchangeDialog, openModelImport } from '../src/exchange/exchangeDialogs.ts';
import { setModelImportOptions } from '../src/exchange/importModel.ts';
import { Workbench } from '../src/workbench/Workbench.tsx';
import { FakeEventSource } from './fakeEventSource.ts';
import * as fixtures from './fixtures/archisurance.ts';
import { useLayoutHeight } from './layoutHeight.ts';
import { readsSettled, renderWithProviders, useFixtureServer } from './render.tsx';
import {
  IMPORTED_NOTE,
  LAYERED,
  SERVICES,
  storedAndRead as storedAndReadBy,
  storedView,
  type StoredView,
} from './storedView.ts';

/** The objects of External Business Services, in their stored order. */
const [FIRST, SECOND, THIRD] = ['4081', '4079', '4080'] as const;
/** The name in the model tree of the element that the third shows. */
const THIRD_NAME = 'Customer Information Service';
/** Business processes and internal actors / roles: an object, one that holds four, and another. */
const PROCESSES = '4082';
const [BEFORE, HOLDING, AFTER] = ['4094', '4088', '4095'] as const;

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

const host = () => {
  const found = document.querySelector<HTMLElement>(`[data-view="${LAYERED}"]`);
  if (found === null) {
    throw new Error('No view');
  }
  return found;
};
const canvas = () => host().querySelector('svg');
const row = (title: string) => {
  const found = [...document.querySelectorAll<HTMLElement>('[role="treeitem"]')].find(
    (each) => each.title === title,
  );
  if (found === undefined) {
    throw new Error(`No tree row ${title}`);
  }
  return found;
};
/** Opens a folder of the model tree, or a view. */
const open = async (title: string) => {
  await waitFor(() => {
    expect(row(title)).toBeTruthy();
  });
  fireEvent.click(row(title));
  fireEvent.doubleClick(row(title));
};
/** The objects among `ids` in the order in which the view draws them, the last in front. */
const drawnOf = (ids: readonly string[]) =>
  [...(canvas()?.querySelectorAll('[data-id]') ?? [])]
    .map((node) => node.getAttribute('data-id') ?? '')
    .filter((id) => ids.includes(id));
const nextTask = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
const figure = (id: string) => canvas()?.querySelector(`[data-id="${id}"]`) ?? null;
/** The point well inside an object, where the view draws it now. */
const pointIn = (id: string) => {
  const place = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(
    figure(id)?.getAttribute('transform') ?? '',
  );
  if (place === null) {
    throw new Error(`No figure ${id}`);
  }
  return { clientX: Number(place[1]) + 12, clientY: Number(place[2]) + 12 };
};
const point = (type: string, at: { clientX: number; clientY: number }) => {
  canvas()?.dispatchEvent(
    new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, ...at }),
  );
};
const click = (id: string) => {
  const at = pointIn(id);
  point('pointerdown', at);
  point('pointerup', at);
  return at;
};
/** Chooses the entry of a path in the view's menu of an object, which it selects. */
const choose = async (id: string, ...path: readonly [string, RegExp][]) => {
  fireEvent.contextMenu(canvas() ?? host(), click(id));
  for (const [menu, entry] of path) {
    fireEvent.click(
      within(await screen.findByRole('menu', { name: menu })).getByRole('menuitem', {
        name: entry,
      }),
    );
  }
};
const bringToFront = (id: string) =>
  choose(id, ['View menu', /^Order/], ['Order', /^Bring to Front/]);
const deleteKeeping = (id: string) => choose(id, ['View menu', /^Delete from View \(keep/]);
/** Drags an object over a distance on the canvas. */
const drag = (id: string, dx: number, dy: number) => {
  const at = pointIn(id);
  const to = { clientX: at.clientX + dx, clientY: at.clientY + dy };
  point('pointerdown', at);
  point('pointermove', to);
  point('pointerup', to);
};
const undo = () => {
  fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
};
const redo = () => {
  fireEvent.keyDown(window, { key: 'y', ctrlKey: true });
};

/** The query client of the workbench that `openView` rendered last. */
let client: QueryClient;
/** The workbench with the Layered View open, over the view as stored. */
async function openView(): Promise<StoredView> {
  const stored = storedView();
  ({ client } = renderWithProviders(<Workbench modelId={fixtures.MODEL_ID} />));
  await open('Layered View');
  await waitFor(() => {
    expect(figure(FIRST)).not.toBeNull();
  });
  FakeEventSource.opened.at(-1)?.emit('hello', { stream: 'S1', lastChange: null });
  await readsSettled();
  return stored;
}
/** Closes the view's tab and opens the view again. */
const reopenView = async () => {
  const tab = [...document.querySelectorAll('.dv-default-tab')].find(
    (each) => each.textContent === 'Layered View',
  );
  fireEvent.click(tab?.querySelector('.dv-default-tab-action') ?? document.body);
  await waitFor(() => {
    expect(document.querySelector(`[data-view="${LAYERED}"]`)).toBeNull();
  });
  await open('Layered View');
  await waitFor(() => {
    expect(figure(FIRST)).not.toBeNull();
  });
  await readsSettled();
};
/** Makes an edit, or undoes one, and waits until the view has read itself after its answer. */
const storedAndRead = (stored: StoredView, make: () => void | Promise<void>) =>
  storedAndReadBy(client, stored, make);
const types = (stored: StoredView) => stored.sent.map((operation) => operation.type);

/** Something that brings an object into External Business Services. */
interface Coming {
  readonly start: () => void;
  /** The object that comes. */
  readonly object: string;
  /** What an Undo or a Redo sends, when it is no `restore`. */
  readonly sends?: 'reparentComponents';
}
/** Puts a note of the palette in that group. */
const drawNote = () => {
  fireEvent.click(
    within(screen.getByRole('complementary', { name: 'Palette' })).getByRole('button', {
      name: 'Note',
    }),
  );
  for (const type of ['pointerdown', 'pointerup']) {
    point(type, { clientX: 620, clientY: 230 });
  }
};
const createNote = async (stored: StoredView): Promise<string> => {
  await storedAndRead(stored, drawNote);
  const note = stored.childrenOf(SERVICES).at(-1) ?? '';
  expect(stored.childrenOf(SERVICES)).toEqual([FIRST, SECOND, THIRD, note]);
  return note;
};
const deleteThird = (stored: StoredView) =>
  storedAndRead(stored, () => {
    click(THIRD);
    fireEvent.keyDown(host(), { key: 'Delete' });
  });
/** The place of the other group's object in External Business Services, in a free part of it. */
const IN_SERVICES = { x: 560, y: 43, width: 115, height: 40 };
/** Tells of a change that another tab made, by the types of its operations. */
const tellChange = (...operations: string[]) => {
  FakeEventSource.opened.at(-1)?.emit('change', {
    lastChange: { by: 'someone', at: '2026-12-26T10:00:00.000Z', operation: operations[0] },
    operations,
  });
};
/** A change that another tab makes, as an object that comes. */
const someoneElse = (object: string, start: (stored: StoredView) => void) => (stored: StoredView) =>
  Promise.resolve({
    object,
    start: () => {
      start(stored);
    },
  });

/** The ways in which an object comes into the group, each once the view shows the state before. */
type Way = readonly [string, (stored: StoredView) => Promise<Coming>];
const steps: readonly Way[] = [
  [
    'an Undo of Delete from View',
    async (stored) => {
      await deleteThird(stored);
      return { start: undo, object: THIRD };
    },
  ],
  [
    'an Undo of a delete in the model tree',
    async (stored) => {
      await open('Business');
      await open('Products');
      await waitFor(() => {
        expect(row(THIRD_NAME)).toBeTruthy();
      });
      fireEvent.click(row(THIRD_NAME));
      fireEvent.keyDown(row(THIRD_NAME), { key: 'Delete', code: 'Delete' });
      const dialog = await screen.findByRole('dialog', { name: 'Delete' });
      await storedAndRead(stored, () => {
        fireEvent.click(within(dialog).getByRole('button', { name: 'Yes' }));
      });
      return { start: undo, object: THIRD };
    },
  ],
  [
    'a Redo of a create',
    async (stored) => {
      const note = await createNote(stored);
      await storedAndRead(stored, undo);
      return { start: redo, object: note };
    },
  ],
  [
    'an Undo of a nesting',
    async (stored) => {
      await storedAndRead(stored, () => {
        drag(THIRD, 700, 0);
      });
      expect(stored.childrenOf(SERVICES)).toEqual([FIRST, SECOND]);
      return { start: undo, object: THIRD, sends: 'reparentComponents' };
    },
  ],
  [
    'a Redo of a nesting',
    async (stored) => {
      await storedAndRead(stored, () => {
        drag(AFTER, 0, -180);
      });
      expect(stored.childrenOf(SERVICES)).toEqual([FIRST, SECOND, THIRD, AFTER]);
      await storedAndRead(stored, undo);
      return { start: redo, object: AFTER, sends: 'reparentComponents' };
    },
  ],
];
const others: readonly Way[] = [
  [
    'an import that updates the view',
    async () => {
      setModelImportOptions({ update: true, updateAll: false, showStatus: false });
      act(() => {
        openModelImport(fixtures.MODEL_ID, 'Archisurance');
      });
      const dialog = await screen.findByRole('dialog', { name: 'Import Model' });
      fireEvent.change(dialog.querySelector('input[type="file"]') ?? dialog, {
        target: { files: [new File(['<archimate:model/>'], 'other.archimate')] },
      });
      return {
        start: () => {
          fireEvent.click(within(dialog).getByRole('button', { name: 'Import' }));
        },
        object: IMPORTED_NOTE,
      };
    },
  ],
  [
    "another tab's paste",
    someoneElse('their-note', (stored) => {
      stored.byAnother.addNote('their-note', SERVICES);
      tellChange('paste');
    }),
  ],
  [
    "another tab's nesting",
    someoneElse(AFTER, (stored) => {
      stored.byAnother.place(AFTER, IN_SERVICES, SERVICES);
      tellChange('reparentComponents');
    }),
  ],
  [
    'a missed change of another tab',
    someoneElse('their-note', (stored) => {
      stored.byAnother.addNote('their-note', SERVICES);
      FakeEventSource.opened.at(-1)?.emit('hello', {
        lastChange: { by: 'someone', at: '2026-12-26T10:00:00.000Z', operation: 'paste' },
        stream: 'S2',
      });
    }),
  ],
];

/**
 * Selects an object, so that the gesture on it opens no Properties of its own: these read the view as
 * they open, since the tests' query client takes no answer for fresh.
 */
const select = async (id: string) => {
  click(id);
  await readsSettled();
};
const selectFirst = () => select(FIRST);
/** Where the view draws an object now, if it does. */
const drawnAt = (id: string) => figure(id)?.getAttribute('transform');
/** Starts what brings the object, and waits until it is made and the screen does not show it yet. */
const comeUnread = async (stored: StoredView, { start, object }: Coming) => {
  const onScreen = stored.holdRead();
  const before = drawnAt(object);
  start();
  await waitFor(() => {
    expect(onScreen.begun()).toBe(true);
  });
  expect(stored.childrenOf(SERVICES)).toContain(object);
  expect(drawnAt(object)).toBe(before);
};
/** The first object of the group is in front of all that the group held, in the model and drawn. */
const firstInFront = async (stored: StoredView, siblings: readonly string[]) => {
  const inOrder = [...siblings.filter((id) => id !== FIRST), FIRST];
  await waitFor(() => {
    expect(stored.childrenOf(SERVICES)).toEqual(inOrder);
  });
  expect(stored.statuses).not.toContain(409);
  await waitFor(() => {
    expect(drawnOf(inOrder)).toEqual(inOrder);
  });
};

/** Bring to Front of an object is made on the view as shown: it reads nothing of its own. */
const orderedAsShown = async (stored: StoredView, id: string) => {
  const answer = stored.holdAnswer('reorderComponents');
  const reads = stored.reads();
  await bringToFront(id);
  await waitFor(() => {
    expect(types(stored).at(-1)).toBe('reorderComponents');
  });
  expect(stored.reads()).toBe(reads);
  answer.open();
};

describe('a gesture right after objects came into the view by another way than its own edits (#506)', () => {
  it.each([...steps, ...others])(
    'Order ▸ Bring to Front counts the object of %s that the view has not read yet, as Archi does',
    async (_way, prepare) => {
      const stored = await openView();
      await comeUnread(stored, await prepare(stored));
      const siblings = stored.childrenOf(SERVICES);
      await bringToFront(FIRST);
      await waitFor(() => {
        expect(types(stored).at(-1)).toBe('reorderComponents');
      });
      await firstInFront(stored, siblings);
    },
  );

  it.each(steps)(
    'Order ▸ Bring to Front counts the object of %s under way, as Archi does',
    async (_way, prepare) => {
      const stored = await openView();
      const { start, object, sends = 'restore' } = await prepare(stored);
      await selectFirst();
      const answer = stored.holdAnswer(sends);
      const before = drawnAt(object);
      const made = types(stored).length;
      start();
      await waitFor(() => {
        expect(types(stored).slice(made)).toEqual([sends]);
      });
      const siblings = stored.childrenOf(SERVICES);
      expect(siblings).toContain(object);
      await bringToFront(FIRST);
      await nextTask();
      expect(types(stored).slice(made)).toEqual([sends]);
      expect(drawnAt(object)).toBe(before);
      answer.open();
      await waitFor(() => {
        expect(types(stored).at(-1)).toBe('reorderComponents');
      });
      await firstInFront(stored, siblings);
    },
  );

  it.each([...steps, ...others])(
    'Delete from View (keep children) takes along the object of %s that the view has not read yet, as Archi does',
    async (_way, prepare) => {
      const stored = await openView();
      await comeUnread(stored, await prepare(stored));
      const children = stored.childrenOf(SERVICES);
      const view = stored.childrenOf(LAYERED);
      await deleteKeeping(SERVICES);
      await waitFor(() => {
        expect(types(stored).at(-1)).toBe('compound');
      });
      // The group left the view, and each of its children is in the view itself.
      expect(stored.childrenOf(LAYERED)).toEqual([
        ...view.filter((id) => id !== SERVICES),
        ...children,
      ]);
      expect(stored.statuses).not.toContain(409);
    },
  );

  it('Order ▸ right after an Undo of Delete from View (keep children) counts the object that comes back, and not the children that it takes again', async () => {
    const stored = await openView();
    const before = stored.childrenOf(PROCESSES);
    expect(before).toEqual([BEFORE, HOLDING, AFTER]);
    const kept = stored.childrenOf(HOLDING);
    await storedAndRead(stored, () => deleteKeeping(HOLDING));
    expect(stored.childrenOf(PROCESSES)).toEqual([BEFORE, AFTER, ...kept]);
    const onScreen = stored.holdRead();
    undo();
    await waitFor(() => {
      expect(onScreen.begun()).toBe(true);
    });
    await bringToFront(BEFORE);
    await waitFor(() => {
      expect(stored.childrenOf(PROCESSES)).toEqual([HOLDING, AFTER, BEFORE]);
    });
    expect(stored.childrenOf(HOLDING)).toEqual(kept);
    expect(stored.statuses).not.toContain(409);
  });

  it('an Undo after such an Order ▸ undoes the Order, the edit made last', async () => {
    const stored = await openView();
    await deleteThird(stored);
    await selectFirst();
    const answer = stored.holdAnswer('restore');
    undo();
    await waitFor(() => {
      expect(types(stored).at(-1)).toBe('restore');
    });
    await bringToFront(FIRST);
    undo();
    answer.open();
    await waitFor(() => {
      expect(types(stored)).toEqual([
        'delete',
        'restore',
        'reorderComponents',
        'reorderComponents',
      ]);
    });
    // The Order counted the object, and the Undo is the inverse of the Order.
    expect(stored.sent[2]).toMatchObject({
      changes: [SECOND, THIRD, FIRST].map((id) => ({ target: { id } })),
    });
    await waitFor(() => {
      expect(stored.childrenOf(SERVICES)).toEqual([FIRST, SECOND, THIRD]);
    });
    expect(stored.statuses).not.toContain(409);
  });

  it('Order ▸ after an Undo whose answer was lost counts what it may have brought back', async () => {
    const stored = await openView();
    await deleteThird(stored);
    stored.loseAnswer('restore');
    await comeUnread(stored, { start: undo, object: THIRD });
    await bringToFront(FIRST);
    await firstInFront(stored, [FIRST, SECOND, THIRD]);
  });

  it('Order ▸ is made on the view as shown, without a read of its own, once the view has read the object', async () => {
    const stored = await openView();
    await deleteThird(stored);
    await storedAndRead(stored, undo);
    expect(figure(THIRD)).not.toBeNull();
    await selectFirst();
    await orderedAsShown(stored, FIRST);
    await firstInFront(stored, [FIRST, SECOND, THIRD]);
  });

  it('Order ▸ is made on the view as shown after an Undo that brings no object, as before', async () => {
    const stored = await openView();
    // A drag in another group, whose Undo the view has not read when the Order is asked for.
    await storedAndRead(stored, () => {
      drag(AFTER, 0, 12);
    });
    const onScreen = stored.holdRead();
    undo();
    await waitFor(() => {
      expect(onScreen.begun()).toBe(true);
    });
    await orderedAsShown(stored, FIRST);
    await firstInFront(stored, [FIRST, SECOND, THIRD]);
  });

  it('Order ▸ is made on the view as shown after a nesting of its own, which it shows at once', async () => {
    const stored = await openView();
    const onScreen = stored.holdRead();
    drag(AFTER, 0, -180);
    await waitFor(() => {
      expect(onScreen.begun()).toBe(true);
    });
    expect(types(stored)).toEqual(['reparentComponents']);
    await orderedAsShown(stored, FIRST);
    await firstInFront(stored, [FIRST, SECOND, THIRD, AFTER]);
  });

  it('Order ▸ is made on the view as shown after an Undo that was refused', async () => {
    const stored = await openView();
    await storedAndRead(stored, () => {
      drag(AFTER, 0, 12);
    });
    // Someone else moved the object of that edit, which the stream has not told yet.
    const shownAt = drawnAt(AFTER);
    stored.byAnother.place(AFTER, { x: 582, y: 20, width: 115, height: 40 });
    undo();
    await waitFor(() => {
      expect(stored.statuses.at(-1)).toBe(409);
      expect(drawnAt(AFTER)).not.toBe(shownAt);
    });
    await selectFirst();
    await orderedAsShown(stored, FIRST);
    await waitFor(() => {
      expect(stored.childrenOf(SERVICES)).toEqual([SECOND, THIRD, FIRST]);
    });
  });

  it('Order ▸ is made on the view as shown after a create that was refused', async () => {
    const stored = await openView();
    // Someone else deleted the group that the note goes into, which the stream has not told yet.
    stored.byAnother.remove(SERVICES);
    drawNote();
    await waitFor(() => {
      expect(stored.statuses.at(-1)).toBe(409);
      expect(figure(SERVICES)).toBeNull();
    });
    await select(BEFORE);
    await orderedAsShown(stored, BEFORE);
    await waitFor(() => {
      expect(stored.childrenOf(PROCESSES)).toEqual([HOLDING, AFTER, BEFORE]);
    });
  });

  it("Order ▸ meets the conflict with another tab's change that brings no object", async () => {
    const stored = await openView();
    await selectFirst();
    const onScreen = stored.holdRead();
    stored.byAnother.place(SECOND, { x: 24, y: 43, width: 103, height: 60 });
    tellChange('setBounds');
    await waitFor(() => {
      expect(onScreen.begun()).toBe(true);
    });
    await bringToFront(FIRST);
    expect(await screen.findByText(/perhaps by someone else/)).toBeTruthy();
    expect(types(stored)).toEqual(['reorderComponents']);
    expect(stored.statuses).toEqual([409]);
    expect(stored.childrenOf(SERVICES)).toEqual([FIRST, SECOND, THIRD]);
  });

  it('Order ▸ leaves a sibling where another tab nested it, without a conflict', async () => {
    const stored = await openView();
    await selectFirst();
    const onScreen = stored.holdRead();
    stored.byAnother.place(SECOND, { x: 10, y: 30, width: 103, height: 60 }, PROCESSES);
    tellChange('reparentComponents');
    await waitFor(() => {
      expect(onScreen.begun()).toBe(true);
    });
    await bringToFront(FIRST);
    await firstInFront(stored, [FIRST, THIRD]);
    expect(stored.childrenOf(PROCESSES)).toEqual([BEFORE, HOLDING, AFTER, SECOND]);
  });

  it('Delete from View (keep children) deletes a container where another tab nested it, and its children stay there', async () => {
    const stored = await openView();
    await selectFirst();
    const onScreen = stored.holdRead();
    stored.byAnother.place(SERVICES, { x: 10, y: 30, width: 400, height: 100 }, PROCESSES);
    tellChange('reparentComponents');
    await waitFor(() => {
      expect(onScreen.begun()).toBe(true);
    });
    await deleteKeeping(SERVICES);
    await waitFor(() => {
      expect(stored.statuses).toEqual([200]);
    });
    expect(stored.childrenOf(PROCESSES)).toEqual([BEFORE, HOLDING, AFTER, FIRST, SECOND, THIRD]);
  });

  it.each([
    ['Order ▸ Bring to Front', true],
    ['Delete from View (keep children)', false],
  ])(
    '%s counts the new object of an edit under way when the view was closed and opened again',
    async (_gesture, order) => {
      const stored = await openView();
      const store = stored.holdStore('addComponents');
      drawNote();
      await waitFor(() => {
        expect(types(stored)).toEqual(['addComponents']);
      });
      await reopenView();
      await (order ? bringToFront(FIRST) : deleteKeeping(SERVICES));
      await nextTask();
      expect(types(stored)).toEqual(['addComponents']);
      store.open();
      await waitFor(() => {
        expect(stored.statuses).toEqual([200, 200]);
      });
      const note = (stored.sent[0] as Extract<Operation, { type: 'addComponents' }>).components[0]
        ?.object.id as string;
      expect(stored.childrenOf(order ? SERVICES : LAYERED).slice(-4)).toEqual(
        order ? [SECOND, THIRD, note, FIRST] : [FIRST, SECOND, THIRD, note],
      );
    },
  );
});
