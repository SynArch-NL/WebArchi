// @vitest-environment happy-dom

// Order ▸ and Delete from View (keep children) right after objects came into a container of the open
// view by another way than the view's own edits (#506): an Undo or a Redo, under way or answered and
// not read yet, an import that updates the view, an edit made before the view was closed and opened
// again, and another tab's change; new objects, and objects of the view that were nested there. And
// when they are made on the view as shown: once the view has read the objects, after a step or an edit
// that was refused, and after another tab's change that brings none. Each is held to
// what the app-api stores (`storedView.ts`), which is what Archi's list of children holds after the same
// commands (DeleteDiagramObjectCommand and CreateDiagramObjectCommand with ObjectPositionAction and
// DeleteContainerAction). The view's own edits that add objects are tested in `views.test.tsx`
// (#476), and here what the menu offers right after one (#507), the steps that take objects away or change them in `afterUndo.test.tsx` (#585), and the
// touch shell in `touchMenus.test.tsx`.

import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { CopySnapshot, Operation } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, onTestFinished } from 'vitest';

import { openModelImport } from '../src/exchange/exchangeDialogs.ts';
import { setModelImportOptions } from '../src/exchange/importModel.ts';
import { clearCopy, holdCopy } from '../src/views/clipboard.ts';
import { FakeEventSource } from './fakeEventSource.ts';
import * as fixtures from './fixtures/archisurance.ts';
import {
  AFTER,
  BEFORE,
  bringToFront,
  canvas,
  click,
  closeView,
  deleteKeeping,
  drag,
  drawnAt,
  drawnOf,
  drawNote,
  drop,
  figure,
  FIRST,
  HOLDING,
  holdStaleReads,
  host,
  nextTask,
  open,
  openView,
  OUTSIDE,
  point,
  PROCESSES,
  redo,
  row,
  SECOND,
  select,
  startOpening,
  storedAndRead,
  storedUnread,
  tellChange,
  THIRD,
  types,
  undo,
  useLayeredView,
} from './layeredView.tsx';
import { notices } from './notices.ts';
import { readsSettled, server } from './render.tsx';
import { IMPORTED_NOTE, LAYERED, PASTED_NOTE, SERVICES, type StoredView } from './storedView.ts';

/** The name in the model tree of the element that the third shows. */
const THIRD_NAME = 'Customer Information Service';

useLayeredView();

/** Something that brings an object into External Business Services. */
interface Coming {
  readonly start: () => void;
  /** The object that comes. */
  readonly object: string;
  /** What an Undo or a Redo sends, when it is no `restore`. */
  readonly sends?: 'reparentComponents';
  /** Whether the view shows it at once, as an Undo or a Redo of an edit of its own (#566). */
  readonly shown?: true;
}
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
/** A change that another tab makes, as an object that comes. */
const someoneElse = (object: string, start: (stored: StoredView) => void) => (stored: StoredView) =>
  Promise.resolve({
    object,
    start: () => {
      start(stored);
    },
  });

/** Deletes the element of the third in the model tree, which an Undo brings back. */
const undoInTree = async (stored: StoredView): Promise<Coming> => {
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
};
/** The ways in which an object comes into the group, each once the view shows the state before. */
type Way = readonly [string, (stored: StoredView) => Promise<Coming>];
const steps: readonly Way[] = [
  [
    'an Undo of Delete from View',
    async (stored) => {
      await deleteThird(stored);
      return { start: undo, object: THIRD, shown: true };
    },
  ],
  ['an Undo of a delete in the model tree', undoInTree],
  [
    'a Redo of a create',
    async (stored) => {
      const note = await createNote(stored);
      await storedAndRead(stored, undo);
      return { start: redo, object: note, shown: true };
    },
  ],
  [
    'an Undo of a nesting',
    async (stored) => {
      await storedAndRead(stored, () => {
        drag(THIRD, 700, 0);
      });
      expect(stored.childrenOf(SERVICES)).toEqual([FIRST, SECOND]);
      return { start: undo, object: THIRD, sends: 'reparentComponents', shown: true };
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
      return { start: redo, object: AFTER, sends: 'reparentComponents', shown: true };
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

const selectFirst = () => select(FIRST);
/** Starts what brings the object, and says that the screen shows it at once, or as before. */
const startsAtOnce = ({ start, object, shown }: Coming) => {
  const before = drawnAt(object);
  start();
  if (shown === true) {
    expect(drawnAt(object)).toBeDefined();
    expect(drawnAt(object)).not.toBe(before);
  } else {
    expect(drawnAt(object)).toBe(before);
  }
};
/**
 * Starts what brings the object, and waits until it is made and the view has not read it yet. A gesture
 * that reads the view itself does so once it is asked for and the reads are let through.
 */
const comeUnread = async (stored: StoredView, coming: Coming) => {
  const onScreen = holdStaleReads(stored);
  startsAtOnce(coming);
  await waitFor(() => {
    expect(onScreen.begun()).toBe(true);
  });
  expect(stored.childrenOf(SERVICES)).toContain(coming.object);
  return onScreen;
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

/** Bring to Front of an object is made on the view as shown: it is sent while no read is answered. */
const orderedAsShown = async (stored: StoredView, id: string) => {
  const reads = stored.holdReads();
  await bringToFront(id);
  await waitFor(() => {
    expect(types(stored).at(-1)).toBe('reorderComponents');
  });
  reads.open();
};

describe('a gesture right after objects came into the view by another way than its own edits (#506)', () => {
  it.each([...steps, ...others])(
    'Order ▸ Bring to Front counts the object of %s that the view has not read yet, as Archi does',
    async (_way, prepare) => {
      const stored = await openView();
      const onScreen = await comeUnread(stored, await prepare(stored));
      const siblings = stored.childrenOf(SERVICES);
      await bringToFront(FIRST);
      onScreen.open();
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
      const coming = await prepare(stored);
      const { object, sends = 'restore' } = coming;
      await selectFirst();
      const answer = stored.holdAnswer(sends);
      const made = types(stored).length;
      startsAtOnce(coming);
      // Stored, and not answered.
      await waitFor(() => {
        expect(types(stored).slice(made)).toEqual([sends]);
        expect(stored.childrenOf(SERVICES)).toContain(object);
      });
      const siblings = stored.childrenOf(SERVICES);
      await bringToFront(FIRST);
      await nextTask();
      expect(types(stored).slice(made)).toEqual([sends]);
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
      const onScreen = await comeUnread(stored, await prepare(stored));
      const children = stored.childrenOf(SERVICES);
      const view = stored.childrenOf(LAYERED);
      await deleteKeeping(SERVICES);
      onScreen.open();
      await waitFor(() => {
        expect(types(stored).at(-1)).toBe('compound');
        expect(stored.statuses).toHaveLength(stored.sent.length);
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
    const onScreen = holdStaleReads(stored);
    undo();
    await waitFor(() => {
      expect(onScreen.begun()).toBe(true);
    });
    await bringToFront(BEFORE);
    onScreen.open();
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
    // The Undo of an edit that the view did not make, so that the view shows nothing of it.
    const coming = await undoInTree(stored);
    stored.loseAnswer('restore');
    const onScreen = await comeUnread(stored, coming);
    await bringToFront(FIRST);
    onScreen.open();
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

  it('Order ▸ is made on the view as shown once the view has read an Undo that brings no object', async () => {
    const stored = await openView();
    await storedAndRead(stored, () => {
      drag(AFTER, 0, 12);
    });
    // Until the read, it reads the view itself after every Undo (#585, `afterUndo.test.tsx`).
    await storedAndRead(stored, undo);
    await selectFirst();
    await orderedAsShown(stored, FIRST);
    await firstInFront(stored, [FIRST, SECOND, THIRD]);
  });

  it('Order ▸ is made on the view as shown after a nesting of its own, which it shows at once', async () => {
    const stored = await openView();
    const onScreen = holdStaleReads(stored);
    drag(AFTER, 0, -180);
    await waitFor(() => {
      expect(onScreen.begun()).toBe(true);
    });
    expect(types(stored)).toEqual(['reparentComponents']);
    await orderedAsShown(stored, FIRST);
    onScreen.open();
    await firstInFront(stored, [FIRST, SECOND, THIRD, AFTER]);
  });

  it('Order ▸ is made on the view as shown once it has read a new object of its own', async () => {
    const stored = await openView();
    await storedAndRead(stored, drawNote);
    await selectFirst();
    await orderedAsShown(stored, FIRST);
  });

  it('Order ▸ is made on the view as shown after a paste that came to nothing', async () => {
    onTestFinished(clearCopy);
    const stored = await openView();
    server.use(
      http.post('*/api/models/:modelId/views/:viewId/snapshot', () =>
        HttpResponse.json({ code: 'StorageUnavailable', message: 'down' }, { status: 503 }),
      ),
    );
    await selectFirst();
    fireEvent.keyDown(host(), { key: 'c', ctrlKey: true });
    fireEvent.keyDown(host(), { key: 'v', ctrlKey: true });
    await screen.findAllByRole('alert');
    await readsSettled();
    await orderedAsShown(stored, FIRST);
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
    const onScreen = holdStaleReads(stored);
    stored.byAnother.place(SECOND, { x: 24, y: 43, width: 103, height: 60 });
    tellChange('setBounds');
    await waitFor(() => {
      expect(onScreen.begun()).toBe(true);
    });
    await bringToFront(FIRST);
    onScreen.open();
    expect(await screen.findByText(/perhaps by someone else/)).toBeTruthy();
    expect(types(stored)).toEqual(['reorderComponents']);
    expect(stored.statuses).toEqual([409]);
    expect(stored.childrenOf(SERVICES)).toEqual([FIRST, SECOND, THIRD]);
  });

  it('Order ▸ leaves a sibling where another tab nested it, without a conflict', async () => {
    const stored = await openView();
    await selectFirst();
    const onScreen = holdStaleReads(stored);
    stored.byAnother.place(SECOND, { x: 10, y: 30, width: 103, height: 60 }, PROCESSES);
    tellChange('reparentComponents');
    await waitFor(() => {
      expect(onScreen.begun()).toBe(true);
    });
    await bringToFront(FIRST);
    onScreen.open();
    await firstInFront(stored, [FIRST, THIRD]);
    expect(stored.childrenOf(PROCESSES)).toEqual([BEFORE, HOLDING, AFTER, SECOND]);
  });

  it('Delete from View (keep children) deletes a container where another tab nested it, and its children stay there', async () => {
    const stored = await openView();
    await selectFirst();
    const onScreen = holdStaleReads(stored);
    stored.byAnother.place(SERVICES, { x: 10, y: 30, width: 400, height: 100 }, PROCESSES);
    tellChange('reparentComponents');
    await waitFor(() => {
      expect(onScreen.begun()).toBe(true);
    });
    await deleteKeeping(SERVICES);
    onScreen.open();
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
      await closeView();
      await startOpening();
      await nextTask();
      // The view waits for the edit, so the gesture is made on the view with the note (#587).
      expect(figure(FIRST)).toBeNull();
      store.open();
      await waitFor(() => {
        expect(figure(FIRST)).not.toBeNull();
      });
      await (order ? bringToFront(FIRST) : deleteKeeping(SERVICES));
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

describe("the menu right after the view's own edit that adds an object (#507)", () => {
  const FORWARD = /^Bring (to Front|Forward)/;
  const BACK = /^Send (to Back|Backward)/;
  const paste = () => {
    fireEvent.keyDown(host(), { key: 'v', ctrlKey: true });
  };
  /** Takes the Note of the palette, which the next press on the canvas puts there. */
  const chooseNote = () => {
    fireEvent.click(
      within(screen.getByRole('complementary', { name: 'Palette' })).getByRole('button', {
        name: 'Note',
      }),
    );
  };
  /** The view with a copy of a note held, which a paste puts into the view itself, as Archi does. */
  const openedWithCopy = async () => {
    const stored = await openView();
    onTestFinished(clearCopy);
    const bounds = { eClass: 'Bounds', x: 0, y: 0, width: 80, height: 60 };
    holdCopy({
      model: fixtures.MODEL_ID,
      viewClass: 'ArchimateDiagramModel',
      objects: [{ eClass: 'DiagramModelNote', id: 'copied', content: 'A note', bounds }],
      connections: [],
      concepts: [],
      profiles: [],
    } satisfies CopySnapshot);
    return stored;
  };
  /** What the menu of an object offers: which entries of Order ▸, and whether its children can be kept. */
  const offers = async (id: string) => {
    fireEvent.contextMenu(canvas() ?? host(), click(id));
    const menu = await screen.findByRole('menu', { name: 'View menu' });
    const keeps = within(menu).queryByRole('menuitem', { name: /^Delete from View \(keep/ });
    fireEvent.click(within(menu).getByRole('menuitem', { name: /^Order/ }));
    const order = await screen.findByRole('menu', { name: 'Order' });
    const enabled = (name: RegExp) =>
      within(order)
        .getAllByRole('menuitem', { name })
        .map((entry) => entry.getAttribute('aria-disabled') !== 'true');
    const offered = { forward: enabled(FORWARD), back: enabled(BACK), keeps: keeps !== null };
    fireEvent.keyDown(order, { key: 'Escape' });
    fireEvent.keyDown(menu, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('menu')).toBeNull();
    });
    return offered;
  };
  const inFront = { forward: [false, false], back: [true, true] };
  const between = { forward: [true, true], back: [true, true] };

  it('offers Order ▸ for the object in front of the view after a paste, as Archi does, and not for the one in front in a group', async () => {
    const stored = await openedWithCopy();
    const front = stored.childrenOf(LAYERED).at(-1) ?? '';
    expect(await offers(front)).toMatchObject(inFront);
    const store = stored.holdStore('paste');
    const onScreen = holdStaleReads(stored);
    paste();
    // From when it is asked for, and until the view has read it.
    expect(await offers(front)).toMatchObject(between);
    expect(await offers(THIRD)).toMatchObject(inFront);
    store.open();
    await waitFor(() => {
      expect(onScreen.begun()).toBe(true);
    });
    expect(figure(PASTED_NOTE)).toBeNull();
    expect(await offers(front)).toMatchObject(between);
    expect(await offers(THIRD)).toMatchObject(inFront);
    await bringToFront(front);
    // Until the read it stays offered, and then does nothing.
    await bringToFront(front);
    onScreen.open();
    await waitFor(() => {
      expect(stored.childrenOf(LAYERED).slice(-2)).toEqual([PASTED_NOTE, front]);
    });
    await waitFor(() => {
      expect(drawnOf([PASTED_NOTE, front])).toEqual([PASTED_NOTE, front]);
    });
    expect(await offers(front)).toMatchObject(inFront);
    expect(types(stored)).toEqual(['paste', 'reorderComponents']);
    expect(notices()).toEqual([]);
  });

  it('offers it for the object in front of the group that a new note goes into, and not for the one in front of the view', async () => {
    const stored = await openView();
    const front = stored.childrenOf(LAYERED).at(-1) ?? '';
    const onScreen = await storedUnread(stored, drawNote);
    expect(await offers(THIRD)).toMatchObject(between);
    expect(await offers(front)).toMatchObject(inFront);
    await bringToFront(THIRD);
    onScreen.open();
    await waitFor(() => {
      expect(stored.childrenOf(SERVICES).at(-1)).toBe(THIRD);
    });
    expect(stored.childrenOf(SERVICES)).toHaveLength(4);
  });

  it.each([
    ['a note', drawNote],
    [
      "the Magic Connector's new element",
      async () => {
        fireEvent.click(
          within(screen.getByRole('complementary', { name: 'Palette' })).getByRole('button', {
            name: 'Magic Connector',
          }),
        );
        click(FIRST);
        for (const type of ['pointerdown', 'pointerup']) {
          point(type, { clientX: 620, clientY: 230 });
        }
        for (const name of [/^Associated to\W*$/, /^Business\W*$/, /^Business Service$/]) {
          fireEvent.click(await screen.findByRole('menuitem', { name }));
        }
        await act(nextTask);
      },
    ],
  ] as const)(
    'offers it from when %s is asked for, while an edit before it is not answered',
    async (_what, make) => {
      const stored = await openView();
      stored.relate('r0', 'elA', 'elB', 'AssociationRelationship');
      const store = stored.holdStore('reorderComponents');
      // Of an object of the view itself, so the group stays as it is.
      await bringToFront(stored.childrenOf(LAYERED)[0] ?? '');
      expect(await offers(THIRD)).toMatchObject(inFront);
      await make();
      expect(await offers(THIRD)).toMatchObject(between);
      expect(stored.childrenOf(SERVICES)).toHaveLength(3);
      store.open();
      await waitFor(() => {
        expect(stored.childrenOf(SERVICES)).toHaveLength(4);
      });
    },
  );

  it('offers it for what a drop from the model tree puts a new object in front of', async () => {
    const stored = await openView();
    // The drop reads the relationships of what it adds.
    stored.relate('r0', 'elA', 'elB', 'AssociationRelationship');
    const front = stored.childrenOf(LAYERED).at(-1) ?? '';
    const onScreen = await storedUnread(stored, () => {
      drop('1226', OUTSIDE);
    });
    expect(await offers(front)).toMatchObject(between);
    expect(await offers(THIRD)).toMatchObject(inFront);
    onScreen.open();
  });

  it('offers it for the object in front of the group that a drop from the model tree goes into', async () => {
    const stored = await openView();
    stored.relate('r0', 'elA', 'elB', 'AssociationRelationship');
    const front = stored.childrenOf(LAYERED).at(-1) ?? '';
    const relations = stored.holdRelations();
    drop('1226', { clientX: 620, clientY: 230 });
    // While the drop reads the relationships, and once it is stored.
    expect(await offers(THIRD)).toMatchObject(between);
    expect(await offers(front)).toMatchObject(inFront);
    const onScreen = await storedUnread(stored, () => {
      relations.open();
    });
    expect(stored.childrenOf(SERVICES)).toHaveLength(4);
    expect(await offers(THIRD)).toMatchObject(between);
    expect(await offers(front)).toMatchObject(inFront);
    onScreen.open();
  });

  it('does not offer it after a drop that only connects what the view shows', async () => {
    const stored = await openView();
    stored.relate('r1', '1202', '1226', 'AssociationRelationship');
    const front = stored.childrenOf(LAYERED).at(-1) ?? '';
    const children = stored.childrenOf(LAYERED);
    const onScreen = await storedUnread(stored, () => {
      drop('r1', OUTSIDE);
    });
    expect(types(stored)).toEqual(['addComponents']);
    expect(stored.childrenOf(LAYERED)).toEqual(children);
    expect(await offers(front)).toMatchObject(inFront);
    onScreen.open();
  });

  it('offers Delete from View (keep children) for an element that held nothing, once a note goes into it', async () => {
    const stored = await openView();
    expect(await offers(THIRD)).toMatchObject({ keeps: false });
    const onScreen = await storedUnread(stored, () => {
      chooseNote();
      click(THIRD);
    });
    const [note = ''] = stored.childrenOf(THIRD);
    expect(note).not.toBe('');
    expect(figure(note)).toBeNull();
    expect(await offers(THIRD)).toMatchObject({ ...inFront, keeps: true });
    expect(await offers(SECOND)).toMatchObject({ keeps: false });
    await deleteKeeping(THIRD);
    onScreen.open();
    await waitFor(() => {
      expect(stored.childrenOf(SERVICES)).toEqual([FIRST, SECOND, note]);
    });
  });

  it('offers what the view shows again once the paste is refused, before the view has read itself', async () => {
    const stored = await openedWithCopy();
    const front = stored.childrenOf(LAYERED).at(-1) ?? '';
    const store = stored.holdStore('paste');
    stored.refuse('paste');
    paste();
    expect(await offers(front)).toMatchObject(between);
    const onScreen = holdStaleReads(stored);
    store.open();
    await waitFor(() => {
      expect(onScreen.begun()).toBe(true);
    });
    expect(stored.statuses).toEqual([409]);
    expect(await offers(front)).toMatchObject(inFront);
    onScreen.open();
  });
});
