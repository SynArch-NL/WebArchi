// @vitest-environment happy-dom

// Order ▸ and Delete from View (keep children) right after objects came into the open view by
// another way than the view's own edits (#506): an Undo or a Redo, under way or answered and not
// read yet, an import that updates the view, and another tab's change. Each is held to what the
// app-api stores (`storedView.ts`), which is what Archi's list of children holds after the same
// commands (DeleteDiagramObjectCommand and CreateDiagramObjectCommand with ObjectPositionAction and
// DeleteContainerAction). The view's own edits that add objects are tested in `views.test.tsx`
// (#476), and the touch shell in `touchMenus.test.tsx`.

import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { closeExchangeDialog, openModelImport } from '../src/exchange/exchangeDialogs.ts';
import { setModelImportOptions } from '../src/exchange/importModel.ts';
import { Workbench } from '../src/workbench/Workbench.tsx';
import { FakeEventSource } from './fakeEventSource.ts';
import * as fixtures from './fixtures/archisurance.ts';
import { useLayoutHeight } from './layoutHeight.ts';
import { readsSettled, renderWithProviders, useFixtureServer } from './render.tsx';
import { IMPORTED_NOTE, LAYERED, SERVICES, storedView, type StoredView } from './storedView.ts';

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
const undo = () => {
  fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
};
const redo = () => {
  fireEvent.keyDown(window, { key: 'y', ctrlKey: true });
};

/** The workbench with the Layered View open, over the view as stored. */
async function openView(): Promise<StoredView> {
  const stored = storedView();
  renderWithProviders(<Workbench modelId={fixtures.MODEL_ID} />);
  await open('Layered View');
  await waitFor(() => {
    expect(figure(FIRST)).not.toBeNull();
  });
  FakeEventSource.opened.at(-1)?.emit('hello', { stream: 'S1', lastChange: null });
  await readsSettled();
  return stored;
}
/** Makes an edit, or undoes one, and waits until it is stored and the view has read itself after it. */
const storedAndRead = async (stored: StoredView, make: () => void | Promise<void>) => {
  const answers = stored.statuses.length;
  const reads = stored.reads();
  await make();
  await waitFor(() => {
    expect(stored.statuses.length).toBeGreaterThan(answers);
    expect(stored.reads()).toBeGreaterThan(reads);
  });
  await readsSettled();
};
const types = (stored: StoredView) => stored.sent.map((operation) => operation.type);

/** Something that brings an object into External Business Services. */
interface Coming {
  readonly start: () => void;
  /** The object that comes. */
  readonly object: string;
}
/** A note of the palette in that group. */
const createNote = async (stored: StoredView): Promise<string> => {
  fireEvent.click(
    within(screen.getByRole('complementary', { name: 'Palette' })).getByRole('button', {
      name: 'Note',
    }),
  );
  await storedAndRead(stored, () => {
    for (const type of ['pointerdown', 'pointerup']) {
      point(type, { clientX: 620, clientY: 230 });
    }
  });
  const note = stored.childrenOf(SERVICES).at(-1) ?? '';
  expect(stored.childrenOf(SERVICES)).toEqual([FIRST, SECOND, THIRD, note]);
  return note;
};
const deleteThird = (stored: StoredView) =>
  storedAndRead(stored, () => {
    click(THIRD);
    fireEvent.keyDown(host(), { key: 'Delete' });
  });
/** Another tab's paste, which the stream tells as `event`, or which it missed. */
const someoneElse = (event: 'change' | 'hello') => (stored: StoredView) =>
  Promise.resolve({
    object: 'their-note',
    start: () => {
      const lastChange = { by: 'someone', at: '2026-12-26T10:00:00.000Z', operation: 'paste' };
      stored.addNote('their-note', SERVICES);
      FakeEventSource.opened
        .at(-1)
        ?.emit(
          event,
          event === 'change' ? { lastChange, operations: ['paste'] } : { lastChange, stream: 'S2' },
        );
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
  ["another tab's change", someoneElse('change')],
  ['a missed change of another tab', someoneElse('hello')],
];

/**
 * Selects the first object, so that the gesture on it opens no Properties of its own: these read the
 * view as they open, since the tests' query client takes no answer for fresh.
 */
const selectFirst = async () => {
  click(FIRST);
  await readsSettled();
};
/** Starts what brings the object, and waits until it is made and the screen lacks it still. */
const comeUnread = async (stored: StoredView, { start, object }: Coming) => {
  const onScreen = stored.holdRead();
  start();
  await waitFor(() => {
    expect(onScreen.begun()).toBe(true);
  });
  expect(stored.childrenOf(SERVICES)).toContain(object);
  expect(figure(object)).toBeNull();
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
      const { start, object } = await prepare(stored);
      await selectFirst();
      const answer = stored.holdAnswer('restore');
      start();
      await waitFor(() => {
        expect(types(stored).at(-1)).toBe('restore');
      });
      const siblings = stored.childrenOf(SERVICES);
      expect(siblings).toContain(object);
      await bringToFront(FIRST);
      await nextTask();
      expect(types(stored).at(-1)).toBe('restore');
      expect(figure(object)).toBeNull();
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
    const answer = stored.holdAnswer('reorderComponents');
    const reads = stored.reads();
    await bringToFront(FIRST);
    await waitFor(() => {
      expect(types(stored).at(-1)).toBe('reorderComponents');
    });
    expect(stored.reads()).toBe(reads);
    answer.open();
    await firstInFront(stored, [FIRST, SECOND, THIRD]);
  });

  it('Order ▸ is made on the view as shown after an Undo that brings no object, as before', async () => {
    const stored = await openView();
    // A drag in another group, whose Undo the view has not read when the Order is asked for.
    const at = pointIn(AFTER);
    await storedAndRead(stored, () => {
      point('pointerdown', at);
      point('pointermove', { ...at, clientY: at.clientY + 12 });
      point('pointerup', { ...at, clientY: at.clientY + 12 });
    });
    const onScreen = stored.holdRead();
    undo();
    await waitFor(() => {
      expect(onScreen.begun()).toBe(true);
    });
    const answer = stored.holdAnswer('reorderComponents');
    const reads = stored.reads();
    await bringToFront(FIRST);
    await waitFor(() => {
      expect(types(stored).at(-1)).toBe('reorderComponents');
    });
    expect(stored.reads()).toBe(reads);
    answer.open();
    await firstInFront(stored, [FIRST, SECOND, THIRD]);
  });
});
