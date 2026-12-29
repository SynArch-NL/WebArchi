// @vitest-environment happy-dom

// A gesture right after an Undo or a Redo, before the view has read what it left (#566, #585): the
// view shows at once what the Undo or the Redo leaves of its own edits, so a drag is built on that and
// is stored where it was dropped, and Order ▸ and Delete from View (keep children) are made on the view
// as stored, whatever the step did to the children of the container. Each is held to what the app-api
// stores (`storedView.ts`), and to what Archi's command stack does at once. What an Undo or a Redo that
// brings an object does to Order ▸ is in `addedObjects.test.tsx` (#506), and the touch shell in
// `touchMenus.test.tsx`.

import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Operation } from '@webarchi/app-api-client';
import { NUDGE_REST_MS } from '@webarchi/diagram';
import { TREE_DRAG_FORMAT, treeDragModelFormat } from '@webarchi/editing';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, onTestFinished, vi } from 'vitest';

import { closeFindReplace } from '../src/model/findReplace.ts';
import { painterSourceOf, setPainterSource } from '../src/views/formatPainter.ts';
import * as fixtures from './fixtures/archisurance.ts';
import { gate } from './gate.ts';
import {
  AFTER,
  BEFORE,
  bringToFront,
  canvas,
  choose,
  click,
  closeView,
  deleteKeeping,
  drag,
  drawnOf,
  drawNote,
  figure,
  FIRST,
  forgetRead,
  HOLDING,
  holdStaleReads,
  host,
  nextTask,
  openAgain,
  openView,
  point,
  pointIn,
  PROCESSES,
  redo,
  reopenView,
  row,
  SECOND,
  select,
  storedAndRead,
  storedUnread,
  tellChange,
  THIRD,
  types,
  undo,
  useLayeredView,
} from './layeredView.tsx';
import { readsSettled, server } from './render.tsx';
import { LAYERED, SERVICES, type StoredView } from './storedView.ts';

/** The editor of a name in place, if it is open. */
const labelEditor = () => screen.queryByRole<HTMLInputElement>('textbox', { name: 'Label' });
/** The object of the element Client, whose details the fixtures have. */
const CLIENT = '4071';
/** The connection of a triggering relationship, which may run the other way too. */
const TRIGGERING = '4141';

useLayeredView();

/** The notices of the edits that were not made; the Properties tell in their own what they lack. */
const notices = () =>
  screen
    .queryAllByRole('alert')
    .map((each) => each.textContent)
    .filter((text) => /not done|not made|not possible|takes no change/.test(text));
/** The place of an object on the canvas, as the view draws it now. */
const drawnPlace = (id: string) => {
  const { clientX, clientY } = pointIn(id);
  return { x: clientX - 12, y: clientY - 12 };
};
/** The middle of the first segment of a connection, as the view draws it now. */
const middleOf = (id: string) => {
  const points =
    canvas()?.querySelector(`[data-id="${id}"] polyline`)?.getAttribute('points') ?? '';
  const [from = [], to = []] = points.split(' ').map((pair) => pair.split(',').map(Number));
  const between = (axis: 0 | 1) => ((from[axis] ?? 0) + (to[axis] ?? 0)) / 2;
  return { clientX: between(0), clientY: between(1) };
};
/** The bounds that an edit was sent for each object that it moves within its container. */
const boundsSent = (operation: Operation | undefined) =>
  operation?.type === 'setBounds' ? operation.changes.map(({ bounds }) => bounds) : [];
/** Someone else gives the third object the bounds that an edit was sent for it, as the stream tells. */
const placedByAnother = (stored: StoredView, sentBefore: Operation | undefined) => {
  const [bounds] = boundsSent(sentBefore);
  if (bounds === undefined) {
    throw new Error('No bounds were sent');
  }
  stored.byAnother.place(THIRD, bounds);
  act(() => {
    tellChange('setBounds');
  });
};
/** Waits until moves by the keys would have come to rest and been reported. */
const keysRest = () =>
  act(
    () =>
      new Promise<void>((resolve) => {
        setTimeout(resolve, NUDGE_REST_MS + 50);
      }),
  );
/** Selects another object beside those selected, as the primary one. */
const clickAlso = (id: string) => {
  const at = pointIn(id);
  for (const type of ['pointerdown', 'pointerup']) {
    canvas()?.dispatchEvent(
      new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, ctrlKey: true, ...at }),
    );
  }
  return at;
};
/** Waits until a number of edits and steps were answered, whatever the answers. */
const answered = (stored: StoredView, count: number) =>
  waitFor(() => {
    expect(stored.statuses).toHaveLength(count);
  });
/** Waits until a number of edits and steps were sent. */
const sent = (stored: StoredView, count: number) =>
  waitFor(() => {
    expect(stored.sent).toHaveLength(count);
  });
/** Selects the group, and gives what sets its line width in the Properties. */
const lineWidth = async () => {
  click(SERVICES);
  // The Properties of what was selected before may have the tab too.
  await screen.findByRole('heading', { name: 'External Business Services' });
  fireEvent.click(await screen.findByRole('tab', { name: 'Appearance' }));
  const width = await screen.findByRole('combobox', { name: 'Line Width' });
  await readsSettled();
  return () => {
    fireEvent.change(width, { target: { value: '3' } });
  };
};
/**
 * A format of the group in the Properties, which the view does not show at once, nor knows as its own;
 * the answer sends it, and holds it until the gate that it gives is opened.
 */
const formatInProperties = async (stored: StoredView) => {
  const setFormat = await lineWidth();
  return async () => {
    const store = stored.holdStore('setFormat');
    setFormat();
    await waitFor(() => {
      expect(types(stored).at(-1)).toBe('setFormat');
    });
    return store;
  };
};
/** Paints a format on an object with the Format Painter: an edit of the view that it does not show. */
const paint = (id: string) => {
  onTestFinished(() => {
    setPainterSource(undefined);
  });
  setPainterSource(
    painterSourceOf(fixtures.MODEL_ID, { fillColor: '#123456' }, { eClass: 'DiagramModelGroup' }),
  );
  const palette = within(screen.getByRole('complementary', { name: 'Palette' }));
  fireEvent.click(palette.getByRole('button', { name: /^Format Painter/ }));
  click(id);
  fireEvent.click(palette.getByRole('button', { name: /^Select/ }));
};
/**
 * Two Undos at once: of a format, which the view does not show, and of the drag of the third object out of
 * its group before that. The gate that this gives has the first refused for a reason that passes, so that
 * it stays in the history, and the second, which the view shows, has nothing to do (#567).
 */
const undoWithNothingToDo = async (stored: StoredView) => {
  const place = drawnPlace(THIRD);
  await storedAndRead(stored, () => {
    drag(THIRD, 700, 0);
  });
  await storedAndRead(stored, await lineWidth());
  const refusal = gate();
  server.use(
    http.post(
      '*/api/models/:modelId/operations',
      async () => {
        await refusal.passed;
        return HttpResponse.json(
          { code: 'WritesDisabled', message: 'The storage takes no changes now' },
          { status: 503 },
        );
      },
      { once: true },
    ),
  );
  undo();
  undo();
  expect(drawnPlace(THIRD)).toEqual(place);
  return refusal;
};

/** An own edit that changes where an object is, and what is there before and after it. */
interface Kind {
  readonly name: string;
  readonly make: () => void | Promise<void>;
  /** What the app-api is sent for it, and for its Undo and its Redo. */
  readonly sends: 'reparentComponents' | 'compound' | 'setBounds' | 'reorderComponents';
  readonly object: string;
  readonly before: string;
  readonly after: string;
}
const kinds: readonly Kind[] = [
  {
    name: 'a nesting',
    make: () => {
      drag(AFTER, 0, -180);
    },
    sends: 'reparentComponents',
    object: AFTER,
    before: PROCESSES,
    after: SERVICES,
  },
  {
    name: 'a drag out of a group',
    make: () => {
      drag(THIRD, 700, 0);
    },
    sends: 'reparentComponents',
    object: THIRD,
    before: SERVICES,
    after: LAYERED,
  },
  {
    name: 'Delete from View (keep children)',
    make: () => deleteKeeping(SERVICES),
    sends: 'compound',
    object: FIRST,
    before: SERVICES,
    after: LAYERED,
  },
  // The object stays in its group, but the place of the group is another.
  {
    name: 'a drag of its group',
    make: () => {
      drag(SERVICES, 40, 6);
    },
    sends: 'setBounds',
    object: FIRST,
    before: SERVICES,
    after: SERVICES,
  },
  // Its place stays too, but it has another version, as every child of the group has.
  {
    name: 'an Order ▸ in its group',
    make: () => bringToFront(FIRST),
    sends: 'reorderComponents',
    object: FIRST,
    before: SERVICES,
    after: SERVICES,
  },
];

/** How an edit that is under way does not come into the history, and the status of its answer. */
const notKept: readonly (readonly [string, (stored: StoredView) => void, number])[] = [
  [
    'refused',
    (stored) => {
      stored.refuse('setFormat');
    },
    409,
  ],
  [
    'made without a change',
    (stored) => {
      stored.leaveUnchanged('setFormat');
    },
    200,
  ],
  [
    'stored without its answer',
    (stored) => {
      stored.loseAnswer('setFormat');
    },
    0,
  ],
];

describe('a drag right after an Undo or a Redo (#566)', () => {
  /** Where the step is, and what the view has read, when the drag is made. */
  const moments = [
    'under way',
    'answered and not read',
    'answered, with neither the edit nor the step read',
  ] as const;
  it.each(
    kinds.flatMap((kind) =>
      (['Undo', 'Redo'] as const).flatMap((step) =>
        moments
          // What the second one adds to the others is the same for every kind of edit.
          .filter((moment) => moment !== moments[1] || kind === kinds[2] || kind === kinds[4])
          .map((moment) => [step, kind.name, moment, kind] as const),
      ),
    ),
  )('%s of %s, %s: it is stored where it was dropped', async (step, _name, moment, kind) => {
    const stored = await openView();
    const { object, make, sends } = kind;
    const before = drawnPlace(object);
    const read = moment !== moments[2];
    const ask = (what: () => void | Promise<void>) =>
      read ? storedAndRead(stored, what) : storedUnread(stored, what);
    await ask(make);
    const after = drawnPlace(object);
    if (step === 'Redo') {
      await ask(undo);
      expect(drawnPlace(object)).toEqual(before);
    }
    const count = stored.sent.length;
    const place = step === 'Undo' ? before : after;
    const start = () => {
      (step === 'Undo' ? undo : redo)();
      // The view shows at once what it leaves, as Archi does.
      expect(drawnPlace(object)).toEqual(place);
    };
    let answer: { readonly open: () => void } | undefined;
    let onScreen: { readonly open: () => void } | undefined;
    if (moment === 'under way') {
      answer = stored.holdAnswer(sends);
      start();
      await sent(stored, count + 1);
    } else {
      onScreen = await storedUnread(stored, start);
    }
    drag(object, 8, 6);
    const dropped = { x: place.x + 8, y: place.y + 6 };
    expect(drawnPlace(object)).toEqual(dropped);
    answer?.open();
    await answered(stored, count + 2);
    expect(types(stored).slice(count + 1)).toEqual(['setBounds']);
    expect(stored.placeOf(object)).toEqual(dropped);
    expect(stored.containerOf(object)).toBe(step === 'Undo' ? kind.before : kind.after);
    expect(stored.statuses).not.toContain(409);
    onScreen?.open();
    await readsSettled();
    expect(drawnPlace(object)).toEqual(dropped);
    expect(notices()).toEqual([]);
  });

  it('of the object that an Undo of Delete from View brings back is stored, with the version that it left with', async () => {
    const stored = await openView();
    const place = drawnPlace(THIRD);
    await storedAndRead(stored, () => {
      click(THIRD);
      fireEvent.keyDown(host(), { key: 'Delete' });
    });
    expect(figure(THIRD)).toBeNull();
    await storedUnread(stored, undo);
    expect(drawnPlace(THIRD)).toEqual(place);
    drag(THIRD, 8, 6);
    await waitFor(() => {
      expect(stored.statuses).toEqual([200, 200, 200]);
    });
    expect(stored.placeOf(THIRD)).toEqual({ x: place.x + 8, y: place.y + 6 });
    expect(stored.childrenOf(SERVICES)).toEqual([FIRST, SECOND, THIRD]);
  });

  it('of an object that was dragged and deleted before a read is stored after the Undo of the delete', async () => {
    const stored = await openView();
    const place = drawnPlace(THIRD);
    await storedUnread(stored, () => {
      drag(THIRD, 8, 6);
    });
    await storedUnread(stored, () => {
      click(THIRD);
      fireEvent.keyDown(host(), { key: 'Delete' });
    });
    undo();
    drag(THIRD, 8, 6);
    await waitFor(() => {
      expect(stored.statuses).toEqual([200, 200, 200, 200]);
    });
    expect(stored.placeOf(THIRD)).toEqual({ x: place.x + 16, y: place.y + 12 });
  });

  it('of a new object is stored after the Undo and the Redo of its create, which show it at once', async () => {
    const stored = await openView();
    await storedAndRead(stored, drawNote);
    const note = stored.childrenOf(SERVICES).at(-1) ?? '';
    const place = drawnPlace(note);
    undo();
    expect(figure(note)).toBeNull();
    redo();
    expect(drawnPlace(note)).toEqual(place);
    drag(note, 8, 6);
    await waitFor(() => {
      expect(types(stored)).toEqual(['addComponents', 'delete', 'restore', 'setBounds']);
      expect(stored.statuses).toEqual([200, 200, 200, 200]);
    });
    expect(stored.placeOf(note)).toEqual({ x: place.x + 8, y: place.y + 6 });
  });

  it('of what several Undos in a row leave is stored, before any of them is answered', async () => {
    const stored = await openView();
    const place = drawnPlace(THIRD);
    await storedAndRead(stored, () => {
      drag(THIRD, 8, 6);
    });
    // A nesting, whose answer the three Undos wait for.
    const answer = stored.holdAnswer('reparentComponents');
    await storedAndRead(stored, () => deleteKeeping(HOLDING));
    drag(THIRD, 700, 0);
    await waitFor(() => {
      expect(types(stored).at(-1)).toBe('reparentComponents');
    });
    undo();
    undo();
    undo();
    expect(drawnPlace(THIRD)).toEqual(place);
    drag(THIRD, 20, 10);
    answer.open();
    await waitFor(() => {
      expect(stored.statuses).toHaveLength(7);
    });
    expect(stored.statuses).not.toContain(409);
    expect(stored.placeOf(THIRD)).toEqual({ x: place.x + 20, y: place.y + 10 });
    expect(stored.containerOf(THIRD)).toBe(SERVICES);
    expect(stored.childrenOf(PROCESSES)).toEqual([BEFORE, HOLDING, AFTER]);
  });

  it('is dropped, with a notice, when the Undo is refused, and the view goes back', async () => {
    const stored = await openView();
    const place = drawnPlace(THIRD);
    await storedAndRead(stored, () => {
      drag(THIRD, 700, 0);
    });
    stored.refuse('reparentComponents');
    const store = stored.holdStore('reparentComponents');
    // The read after the refusal, held so that the scene before the Undo shows.
    const onScreen = holdStaleReads(stored);
    undo();
    expect(drawnPlace(THIRD)).toEqual(place);
    drag(THIRD, 8, 6);
    drag(FIRST, 8, 6);
    store.open();
    await screen.findByText('The 2 edits of this view after it were not done either.');
    expect(await screen.findByText(/^Undo Move\/Resize was not possible/)).toBeTruthy();
    expect(drawnPlace(THIRD)).toEqual({ x: place.x + 700, y: place.y });
    onScreen.open();
    await readsSettled();
    expect(types(stored)).toEqual(['reparentComponents', 'reparentComponents']);
    expect(stored.containerOf(THIRD)).toBe(LAYERED);
  });

  it('is not made when the outcome of the Undo is not known, until the view shows what is stored', async () => {
    const stored = await openView();
    await storedAndRead(stored, () => {
      drag(THIRD, 700, 0);
    });
    stored.loseAnswer('reparentComponents');
    const onScreen = await storedUnread(stored, undo);
    expect(notices().join()).toContain('it takes no change until then');
    drag(THIRD, 8, 6);
    // Nor is an Order ▸, although it would read the view itself: one rule holds for every gesture.
    const said = notices().length;
    await bringToFront(FIRST);
    await waitFor(() => {
      expect(notices().length).toBeGreaterThan(said);
    });
    onScreen.open();
    await readsSettled();
    expect(types(stored)).toEqual(['reparentComponents', 'reparentComponents']);
    expect(drawnPlace(THIRD)).toEqual(stored.placeOf(THIRD));
    await storedAndRead(stored, () => {
      drag(THIRD, 8, 6);
    });
    expect(stored.statuses).not.toContain(409);
    expect(stored.containerOf(THIRD)).toBe(SERVICES);
  });

  it.each(notKept)(
    'is stored where it was dropped when the edit that the Undo is of is %s: the Undo does nothing (#567)',
    async (_how, isNotKept, status) => {
      const stored = await openView();
      const place = drawnPlace(THIRD);
      await storedAndRead(stored, () => {
        drag(THIRD, 700, 0);
      });
      const format = await formatInProperties(stored);
      isNotKept(stored);
      const store = await format();
      undo();
      // The Undo is of the format, so the drag out of the group from before it stays.
      expect(drawnPlace(THIRD)).toEqual({ x: place.x + 700, y: place.y });
      const second = drawnPlace(SECOND);
      drag(THIRD, 8, 6);
      drag(SECOND, 8, 6);
      store.open();
      await answered(stored, 4);
      await readsSettled();
      expect(types(stored)).toEqual(['reparentComponents', 'setFormat', 'setBounds', 'setBounds']);
      expect(stored.statuses).toEqual([200, status, 200, 200]);
      expect(stored.containerOf(THIRD)).toBe(LAYERED);
      expect(stored.placeOf(THIRD)).toEqual({ x: place.x + 708, y: place.y + 6 });
      expect(stored.placeOf(SECOND)).toEqual({ x: second.x + 8, y: second.y + 6 });
      expect(drawnPlace(THIRD)).toEqual(stored.placeOf(THIRD));
      // The notice of the format is all that is said.
      expect(notices()).toHaveLength(status === 200 ? 0 : 1);
    },
  );

  it.each(notKept)(
    'after two Undos behind a format that is %s is stored where it was dropped: the first does nothing, and the second undoes the drag before the format (#567)',
    async (_how, isNotKept, status) => {
      const stored = await openView();
      const [third, before] = [drawnPlace(THIRD), drawnPlace(BEFORE)];
      await storedAndRead(stored, () => {
        drag(BEFORE, 0, 12);
      });
      await storedAndRead(stored, () => {
        drag(THIRD, 700, 0);
      });
      const format = await formatInProperties(stored);
      isNotKept(stored);
      const store = await format();
      // The second is held, so that the drag is made while it is under way.
      const second = stored.holdStore('reparentComponents');
      undo();
      undo();
      expect(drawnPlace(THIRD)).toEqual(third);
      store.open();
      await sent(stored, 4);
      expect(drawnPlace(THIRD)).toEqual(third);
      drag(THIRD, 8, 6);
      second.open();
      await answered(stored, 5);
      expect(types(stored).slice(2)).toEqual(['setFormat', 'reparentComponents', 'setBounds']);
      expect(stored.statuses).toEqual([200, 200, status, 200, 200]);
      expect(stored.containerOf(THIRD)).toBe(SERVICES);
      expect(stored.placeOf(THIRD)).toEqual({ x: third.x + 8, y: third.y + 6 });
      expect(stored.placeOf(BEFORE)).toEqual({ x: before.x, y: before.y + 12 });
    },
  );

  it('is dropped, with a notice, when the Undo has nothing to do, as the Undo before it was refused and may be tried again', async () => {
    const stored = await openView();
    const place = drawnPlace(THIRD);
    const refusal = await undoWithNothingToDo(stored);
    drag(THIRD, 8, 6);
    refusal.open();
    await screen.findByText('The edit of this view after it was not done either.');
    expect(drawnPlace(THIRD)).toEqual({ x: place.x + 700, y: place.y });
    await readsSettled();
    expect(types(stored)).toEqual(['reparentComponents', 'setFormat']);
    expect(stored.placeOf(THIRD)).toEqual({ x: place.x + 700, y: place.y });
    // The history has both, in their order.
    await storedAndRead(stored, undo);
    await storedAndRead(stored, undo);
    expect(types(stored).slice(2)).toEqual(['setFormat', 'reparentComponents']);
    expect(drawnPlace(THIRD)).toEqual(place);
  });

  it('that is under way when the Undo turns out to have nothing to do ends, and nothing stays halfway it (#567)', async () => {
    const stored = await openView();
    const third = drawnPlace(THIRD);
    const refusal = await undoWithNothingToDo(stored);
    const [group, first] = [drawnPlace(SERVICES), drawnPlace(FIRST)];
    const at = pointIn(SERVICES);
    const to = { clientX: at.clientX + 100, clientY: at.clientY + 60 };
    point('pointerdown', at);
    point('pointermove', to);
    await waitFor(() => {
      expect(drawnPlace(SERVICES)).toEqual({ x: group.x + 100, y: group.y + 60 });
    });
    // No read puts right what stays.
    const reads = stored.holdReads();
    refusal.open();
    await waitFor(() => {
      expect(drawnPlace(THIRD)).toEqual({ x: third.x + 700, y: third.y });
    });
    expect(drawnPlace(SERVICES)).toEqual(group);
    point('pointerup', to);
    drag(FIRST, 8, 6);
    await answered(stored, 3);
    expect(types(stored)).toEqual(['reparentComponents', 'setFormat', 'setBounds']);
    expect(stored.placeOf(SERVICES)).toEqual(group);
    expect(stored.placeOf(FIRST)).toEqual({ x: first.x + 8, y: first.y + 6 });
    reads.open();
  });

  it('that is under way when the edit of the Undo is refused goes on, and is stored', async () => {
    const stored = await openView();
    await storedAndRead(stored, () => {
      drag(THIRD, 700, 0);
    });
    const format = await formatInProperties(stored);
    stored.refuse('setFormat');
    const store = await format();
    const place = drawnPlace(SERVICES);
    const at = pointIn(SERVICES);
    const to = { clientX: at.clientX + 100, clientY: at.clientY + 60 };
    point('pointerdown', at);
    point('pointermove', to);
    undo();
    store.open();
    await answered(stored, 2);
    await screen.findByText(/^Line Width was not done/);
    expect(drawnPlace(SERVICES)).toEqual({ x: place.x + 100, y: place.y + 60 });
    point('pointerup', to);
    await answered(stored, 3);
    expect(types(stored)).toEqual(['reparentComponents', 'setFormat', 'setBounds']);
    expect(stored.placeOf(SERVICES)).toEqual({ x: place.x + 100, y: place.y + 60 });
  });

  it('is stored where it was dropped when an earlier one went back with a painted format that was refused', async () => {
    const stored = await openView();
    const place = drawnPlace(THIRD);
    stored.refuse('setFormat');
    const store = stored.holdStore('setFormat');
    paint(SECOND);
    await sent(stored, 1);
    // It waits behind the format, which the view does not show, and is dropped with it.
    drag(THIRD, 700, 0);
    const onScreen = holdStaleReads(stored);
    store.open();
    await screen.findByText('The edit of this view after it was not done either.');
    expect(drawnPlace(THIRD)).toEqual(place);
    drag(THIRD, 8, 6);
    await answered(stored, 2);
    expect(stored.statuses).toEqual([409, 200]);
    expect(stored.containerOf(THIRD)).toBe(SERVICES);
    expect(stored.placeOf(THIRD)).toEqual({ x: place.x + 8, y: place.y + 6 });
    onScreen.open();
  });

  it.each([
    [
      'a drag behind a deletion',
      () => {
        click(BEFORE);
        fireEvent.keyDown(host(), { key: 'Delete' });
      },
      'delete',
      'restore',
    ],
    [
      'a drag behind Delete from View (keep children)',
      () => deleteKeeping(SERVICES),
      'compound',
      'compound',
    ],
  ] as const)(
    'waits with the Undos after it: right after %s that is under way, the first undoes the drag and the second the deletion, as in Archi',
    async (_name, remove, removes, restores) => {
      const stored = await openView();
      const start = drawnPlace(THIRD);
      await storedAndRead(stored, () => {
        drag(THIRD, 700, 0);
      });
      const place = drawnPlace(THIRD);
      const answer = stored.holdAnswer(removes);
      await remove();
      await sent(stored, 2);
      // It waits in the view for the answer of the deletion, and so do the Undos behind it.
      drag(THIRD, 8, 6);
      undo();
      undo();
      expect(drawnPlace(THIRD)).toEqual({ x: place.x + 8, y: place.y + 6 });
      // What they leave is not known yet, so a drag now is not made.
      drag(FIRST, 8, 6);
      await waitFor(() => {
        expect(notices().join()).toContain('an Undo or a Redo before it still waits for its turn');
      });
      answer.open();
      await answered(stored, 5);
      expect(types(stored)).toEqual([
        'reparentComponents',
        removes,
        'setBounds',
        'setBounds',
        restores,
      ]);
      expect(stored.statuses).toEqual([200, 200, 200, 200, 200]);
      expect(stored.placeOf(THIRD)).toEqual(place);
      expect(stored.containerOf(SERVICES)).toBe(LAYERED);
      expect(stored.containerOf(BEFORE)).toBe(PROCESSES);
      await readsSettled();
      expect(drawnPlace(THIRD)).toEqual(place);
      // The third undoes the drag from before the deletion.
      await storedAndRead(stored, undo);
      expect(drawnPlace(THIRD)).toEqual(start);
    },
  );

  it('waits with the Undos after it, also when a format in the Properties came in between, which the first one undoes at once', async () => {
    const stored = await openView();
    const start = drawnPlace(THIRD);
    await storedAndRead(stored, () => {
      drag(THIRD, 700, 0);
    });
    const place = drawnPlace(THIRD);
    const answer = stored.holdAnswer('delete');
    click(BEFORE);
    fireEvent.keyDown(host(), { key: 'Delete' });
    await sent(stored, 2);
    drag(THIRD, 8, 6);
    // It goes to the command stack at once, and so in front of the drag that waits.
    (await lineWidth())();
    undo();
    undo();
    undo();
    // The second and the third wait, so neither the deletion nor the first drag is undone yet.
    expect(drawnPlace(THIRD)).toEqual({ x: place.x + 8, y: place.y + 6 });
    expect(figure(BEFORE)).toBeNull();
    answer.open();
    await answered(stored, 7);
    expect(types(stored)).toEqual([
      'reparentComponents',
      'delete',
      'setFormat',
      'setFormat',
      'setBounds',
      'setBounds',
      'restore',
    ]);
    expect(stored.statuses).toEqual(Array(7).fill(200));
    expect(stored.containerOf(THIRD)).toBe(LAYERED);
    expect(stored.placeOf(THIRD)).toEqual(place);
    expect(stored.containerOf(BEFORE)).toBe(PROCESSES);
    expect(notices()).toEqual([]);
    await readsSettled();
    // The fourth undoes the drag out of the group.
    await storedAndRead(stored, undo);
    expect(drawnPlace(THIRD)).toEqual(start);
    expect(stored.containerOf(THIRD)).toBe(SERVICES);
  });

  it('that waits is undone before a format that is asked for after the Undo is stored', async () => {
    const stored = await openView();
    const place = drawnPlace(THIRD);
    const answer = stored.holdAnswer('delete');
    click(BEFORE);
    fireEvent.keyDown(host(), { key: 'Delete' });
    await sent(stored, 1);
    drag(THIRD, 8, 6);
    undo();
    (await lineWidth())();
    answer.open();
    await answered(stored, 4);
    expect(types(stored)).toEqual(['delete', 'setBounds', 'setBounds', 'setFormat']);
    expect(stored.placeOf(THIRD)).toEqual(place);
  });

  it('that waits when the Undo of a format is asked for is stored when the format is refused: the Undo is not of the deletion before it', async () => {
    const stored = await openView();
    const place = drawnPlace(THIRD);
    const answer = stored.holdAnswer('delete');
    click(BEFORE);
    fireEvent.keyDown(host(), { key: 'Delete' });
    await sent(stored, 1);
    drag(THIRD, 8, 6);
    stored.refuse('setFormat');
    (await lineWidth())();
    undo();
    answer.open();
    await answered(stored, 3);
    await readsSettled();
    expect(types(stored)).toEqual(['delete', 'setFormat', 'setBounds']);
    expect(stored.statuses).toEqual([200, 409, 200]);
    expect(stored.placeOf(THIRD)).toEqual({ x: place.x + 8, y: place.y + 6 });
    expect(drawnPlace(THIRD)).toEqual(stored.placeOf(THIRD));
    expect(stored.containerOf(BEFORE)).toBeUndefined();
  });

  it('that waits is not overtaken by a Redo after the Undo of a format: the Redo makes the format again', async () => {
    const stored = await openView();
    const place = drawnPlace(THIRD);
    const answer = stored.holdAnswer('delete');
    click(BEFORE);
    fireEvent.keyDown(host(), { key: 'Delete' });
    await sent(stored, 1);
    drag(THIRD, 8, 6);
    (await lineWidth())();
    undo();
    redo();
    // Nothing is left to redo, and the drag, which was asked for before the format, still waits.
    redo();
    undo();
    undo();
    answer.open();
    await answered(stored, 7);
    expect(types(stored)).toEqual([
      'delete',
      'setFormat',
      'setFormat',
      'setFormat',
      'setFormat',
      'setBounds',
      'setBounds',
    ]);
    expect(stored.placeOf(THIRD)).toEqual(place);
    expect(stored.containerOf(BEFORE)).toBeUndefined();
  });

  it.each([
    ['the Order ▸ after the Undo', [FIRST, SECOND, THIRD], [200, 200, 200, 409]],
    ['the Undo of the first Order ▸', [SECOND, THIRD, FIRST], [200, 200, 409]],
  ] as const)(
    'an Undo that waits between two Order ▸: when %s is refused, the view shows what is stored before it',
    async (refused, order, statuses) => {
      const stored = await openView();
      const answer = stored.holdAnswer('addComponents');
      drawNote();
      await sent(stored, 1);
      await bringToFront(FIRST);
      undo();
      await bringToFront(SECOND);
      const three: readonly string[] = [FIRST, SECOND, THIRD];
      expect(drawnOf(three)).toEqual([THIRD, FIRST, SECOND]);
      const first = stored.holdAnswer('reorderComponents');
      answer.open();
      await waitFor(() => {
        expect(stored.childrenOf(SERVICES).at(-1)).toBe(FIRST);
      });
      const step = stored.holdStore('reorderComponents');
      first.open();
      await sent(stored, 3);
      const onScreen = stored.holdReadsWhile(() => stored.statuses.at(-1) === 409);
      if (refused.startsWith('the Undo')) {
        stored.refuse('reorderComponents');
        step.open();
      } else {
        const last = stored.holdStore('reorderComponents');
        step.open();
        await sent(stored, 4);
        stored.refuse('reorderComponents');
        last.open();
      }
      await waitFor(() => {
        expect(onScreen.begun()).toBe(true);
      });
      expect(stored.statuses).toEqual(statuses);
      expect(drawnOf(three)).toEqual(order);
      expect(stored.childrenOf(SERVICES).filter((id) => three.includes(id))).toEqual(order);
      onScreen.open();
    },
  );

  it('is not made, with a notice, while the Undo waits for an Order ▸ that waits for a new object', async () => {
    const stored = await openView();
    const answer = stored.holdAnswer('addComponents');
    drawNote();
    await waitFor(() => {
      expect(types(stored)).toEqual(['addComponents']);
    });
    await bringToFront(FIRST);
    undo();
    const place = drawnPlace(THIRD);
    drag(THIRD, 8, 6);
    expect(drawnPlace(THIRD)).toEqual(place);
    // Neither is a new object, whose place is in its container as the view shows it.
    drawNote();
    await waitFor(() => {
      expect(notices()).toHaveLength(2);
    });
    expect(notices().join()).toContain('an Undo or a Redo before it still waits for its turn');
    // An Order ▸ reads the view in its turn, so it is made.
    await bringToFront(SECOND);
    answer.open();
    await waitFor(() => {
      expect(types(stored)).toEqual([
        'addComponents',
        'reorderComponents',
        'reorderComponents',
        'reorderComponents',
      ]);
      expect(stored.statuses).toEqual([200, 200, 200, 200]);
    });
    expect(stored.childrenOf(SERVICES)).toEqual([FIRST, THIRD, expect.anything(), SECOND]);
  });

  it('is stored where it was dropped after an Undo in the view that was closed and opened again', async () => {
    const stored = await openView();
    const place = drawnPlace(FIRST);
    await storedAndRead(stored, () => deleteKeeping(SERVICES));
    await reopenView();
    await storedUnread(stored, undo);
    // The model's editing keeps what the edit changed, whichever view showed it.
    expect(figure(SERVICES)).not.toBeNull();
    drag(FIRST, 8, 6);
    await waitFor(() => {
      expect(stored.statuses).toEqual([200, 200, 200]);
    });
    expect(stored.containerOf(FIRST)).toBe(SERVICES);
    expect(stored.placeOf(FIRST)).toEqual({ x: place.x + 8, y: place.y + 6 });
  });

  it.each([
    [
      'someone else gives the object after its Undo the place that it was dragged to',
      async (stored: StoredView) => {
        await storedAndRead(stored, () => {
          drag(THIRD, 16, 12);
        });
        const moved = stored.placeOf(THIRD);
        await storedAndRead(stored, undo);
        placedByAnother(stored, stored.sent[0]);
        return moved;
      },
    ],
    [
      'someone else gives the object the place that it was dragged to before the view has read its Undo',
      async (stored: StoredView) => {
        await storedAndRead(stored, () => {
          drag(THIRD, 16, 12);
        });
        const moved = stored.placeOf(THIRD);
        const onScreen = await storedUnread(stored, undo);
        placedByAnother(stored, stored.sent[0]);
        onScreen.open();
        return moved;
      },
    ],
    [
      'the same drag is made again before the view has read its Undo, and its answer is lost',
      async (stored: StoredView) => {
        await storedAndRead(stored, () => {
          drag(THIRD, 16, 12);
        });
        const moved = stored.placeOf(THIRD);
        const onScreen = await storedUnread(stored, undo);
        stored.loseAnswer('setBounds');
        drag(THIRD, 16, 12);
        await answered(stored, 3);
        onScreen.open();
        return moved;
      },
    ],
    [
      'a drag back to where the object was is stored before the view has read the drag, and its answer is lost',
      async (stored: StoredView) => {
        const place = stored.placeOf(THIRD);
        const onScreen = await storedUnread(stored, () => {
          drag(THIRD, 16, 12);
        });
        stored.loseAnswer('setBounds');
        drag(THIRD, -16, -12);
        await answered(stored, 2);
        onScreen.open();
        return place;
      },
    ],
    [
      'the same drag is made again after its Undo, and its answer is lost',
      async (stored: StoredView) => {
        await storedAndRead(stored, () => {
          drag(THIRD, 16, 12);
        });
        const moved = stored.placeOf(THIRD);
        await storedAndRead(stored, undo);
        stored.loseAnswer('setBounds');
        drag(THIRD, 16, 12);
        await answered(stored, 3);
        return moved;
      },
    ],
    [
      'a drag back to where the object was is stored, and its answer is lost',
      async (stored: StoredView) => {
        const place = stored.placeOf(THIRD);
        await storedAndRead(stored, () => {
          drag(THIRD, 16, 12);
        });
        stored.loseAnswer('setBounds');
        drag(THIRD, -16, -12);
        await answered(stored, 2);
        return place;
      },
    ],
  ] as const)(
    'is stored where it was dropped once the view has read it, when %s, which gives it an earlier version',
    async (_how, prepare) => {
      const stored = await openView();
      const place = await prepare(stored);
      await readsSettled();
      await waitFor(() => {
        expect(drawnPlace(THIRD)).toEqual(place);
      });
      await storedAndRead(stored, () => {
        drag(THIRD, 8, 6);
      });
      expect(stored.statuses.at(-1)).toBe(200);
      expect(stored.placeOf(THIRD)).toEqual({ x: place.x + 8, y: place.y + 6 });
    },
  );

  it.each([
    ['after the Undo of its drag, to where it was dragged', true],
    ['after its drag, back to where it was', false],
  ] as const)(
    'of an object that someone else moved %s, while the view was closed, is stored where it was dropped once the view is opened again',
    async (_how, undone) => {
      const stored = await openView();
      const start = stored.placeOf(THIRD);
      await storedAndRead(stored, () => {
        drag(THIRD, 16, 12);
      });
      const moved = stored.placeOf(THIRD);
      await storedAndRead(stored, undo);
      if (!undone) {
        await storedAndRead(stored, redo);
      }
      await closeView();
      placedByAnother(stored, stored.sent[undone ? 0 : 1]);
      await readsSettled();
      // So the view opens on a read of what is stored now, and not on the one from before.
      forgetRead();
      await openAgain();
      const place = undone ? moved : start;
      expect(drawnPlace(THIRD)).toEqual(place);
      await storedAndRead(stored, () => {
        drag(THIRD, 8, 6);
      });
      expect(stored.statuses.at(-1)).toBe(200);
      expect(stored.placeOf(THIRD)).toEqual({ x: place.x + 8, y: place.y + 6 });
    },
  );

  it.each([
    ['once the view has read it', storedAndRead],
    ['before the view has read it', storedUnread],
  ] as const)(
    'of a new object that Delete from View (keep children) took along unseen is stored in the group after the Undo, %s',
    async (_when, make) => {
      const stored = await openView();
      const unread = await storedUnread(stored, drawNote);
      const note = stored.childrenOf(SERVICES).at(-1) ?? '';
      await make(stored, async () => {
        await deleteKeeping(SERVICES);
        expect(figure(note)).toBeNull();
        unread.open();
      });
      expect(stored.containerOf(note)).toBe(LAYERED);
      await storedUnread(stored, undo);
      expect(stored.containerOf(note)).toBe(SERVICES);
      const place = stored.placeOf(note);
      expect(drawnPlace(note)).toEqual(place);
      // The Redo takes it along again, and does not take it off the screen.
      await storedUnread(stored, redo);
      expect(stored.containerOf(note)).toBe(LAYERED);
      expect(figure(SERVICES)).toBeNull();
      expect(drawnPlace(note)).toEqual(place);
      const onScreen = await storedUnread(stored, undo);
      // The group takes it along, as it is drawn in it.
      drag(SERVICES, 20, 10);
      expect(drawnPlace(note)).toEqual({ x: place.x + 20, y: place.y + 10 });
      drag(note, 8, 6);
      await answered(stored, 7);
      expect(stored.statuses).toEqual(Array(7).fill(200));
      expect(stored.placeOf(note)).toEqual({ x: place.x + 28, y: place.y + 16 });
      onScreen.open();
    },
  );

  it('of an image object and its container, which Delete from View (keep children) changed on the view as stored, finds both drawn as before the edit, with their images', async () => {
    /** Each image of the view, which is 300 by 100. */
    class LoadedImage {
      src = '';
      naturalWidth = 300;
      naturalHeight = 100;
      decode(): Promise<void> {
        return Promise.resolve();
      }
    }
    // The stubs end with the test (`useLayeredView`).
    vi.stubGlobal('Image', LoadedImage);
    const stored = await openView();
    const [image = '', sibling = ''] = stored.childrenOf(HOLDING);
    const { x, y } = stored.placeOf(HOLDING);
    const at = stored.placeOf(image);
    stored.byAnother.change(image, {
      eClass: 'DiagramModelImage',
      archimateElement: undefined,
      imagePath: 'images/map.png',
      bounds: { eClass: 'Bounds', x: at.x - x, y: at.y - y, width: -1, height: -1 },
    });
    // An element shows an image of its own when its feature says so.
    stored.byAnother.change(HOLDING, {
      imagePath: 'images/own.png',
      features: [{ eClass: 'Feature', name: 'imageSource', value: '1' }],
    });
    act(() => {
      tellChange('setFormat');
    });
    await waitFor(() => {
      expect(figure(image)?.querySelector('image')?.getAttribute('width')).toBe('300');
    });
    const drawnBefore = [HOLDING, image].map((id) => figure(id)?.outerHTML);
    expect(drawnBefore[0]).toContain('<image');
    // With a note that the view has not read, the edit is made on the view as stored.
    const unread = await storedUnread(stored, drawNote);
    await storedUnread(stored, async () => {
      await deleteKeeping(HOLDING);
      unread.open();
    });
    expect(stored.containerOf(image)).toBe(PROCESSES);
    const onScreen = await storedUnread(stored, undo);
    expect([HOLDING, image].map((id) => figure(id)?.outerHTML)).toEqual(drawnBefore);
    // Its right edge is the one that the view shows, which is that of the image.
    click(sibling);
    fireEvent.contextMenu(canvas() ?? host(), clickAlso(image));
    for (const [menu, entry] of [
      ['View menu', /^Position/],
      ['Position', /^Align Right/],
    ] as const) {
      fireEvent.click(
        within(await screen.findByRole('menu', { name: menu })).getByRole('menuitem', {
          name: entry,
        }),
      );
    }
    await answered(stored, 4);
    expect(stored.statuses).toEqual(Array(4).fill(200));
    const [aligned] = boundsSent(stored.sent[3]);
    expect(stored.placeOf(sibling).x + (aligned?.width ?? 0)).toBe(at.x + 300);
    onScreen.open();
  });

  it('of a new object that an Order ▸ counted unseen stands in the order that is stored after the Undo and the Redo', async () => {
    const stored = await openView();
    const unread = await storedUnread(stored, drawNote);
    const children = stored.childrenOf(SERVICES);
    const note = children.at(-1) ?? '';
    const ordering = await storedUnread(stored, async () => {
      await bringToFront(FIRST);
      unread.open();
    });
    // The view reads the object only after the Undo, which it showed without it.
    await storedAndRead(stored, () => {
      undo();
      expect(figure(note)).toBeNull();
      ordering.open();
    });
    expect(drawnOf(children)).toEqual(children);
    const onScreen = await storedUnread(stored, redo);
    const ordered = [SECOND, THIRD, note, FIRST];
    expect(stored.childrenOf(SERVICES)).toEqual(ordered);
    expect(drawnOf(children)).toEqual(ordered);
    const place = drawnPlace(note);
    drag(note, 8, 6);
    await answered(stored, 5);
    expect(stored.statuses).not.toContain(409);
    expect(stored.placeOf(note)).toEqual({ x: place.x + 8, y: place.y + 6 });
    onScreen.open();
  });

  /** The view with the second object at its default size, as someone else made it. */
  const openWithDefaultSize = async () => {
    const stored = await openView();
    const { x, y } = drawnPlace(SERVICES);
    const at = drawnPlace(SECOND);
    stored.byAnother.place(SECOND, { x: at.x - x, y: at.y - y, width: -1, height: -1 });
    act(() => {
      tellChange('setBounds');
    });
    await readsSettled();
    return stored;
  };
  /** Match Size of the second object to the first. */
  const matchSize = async () => {
    click(SECOND);
    fireEvent.contextMenu(canvas() ?? host(), clickAlso(FIRST));
    for (const [menu, entry] of [
      ['View menu', /^Position/],
      ['Position', /^Match Size/],
    ] as const) {
      fireEvent.click(
        within(await screen.findByRole('menu', { name: menu })).getByRole('menuitem', {
          name: entry,
        }),
      );
    }
  };

  it('keeps the default size that the Undo of Match Size gives back', async () => {
    const stored = await openWithDefaultSize();
    await matchSize();
    await sent(stored, 1);
    expect(types(stored)).toEqual(['setBounds']);
    undo();
    click(BEFORE);
    drag(SECOND, 8, 6);
    await waitFor(() => {
      expect(stored.statuses).toEqual([200, 200, 200]);
    });
    expect(boundsSent(stored.sent[2])).toMatchObject([{ width: -1, height: -1 }]);
  });

  it('keeps the default size that the view reads as before, when someone else gave it back after a Match Size whose answer was lost', async () => {
    const stored = await openWithDefaultSize();
    const [{ x, y }, group] = [stored.placeOf(SECOND), stored.placeOf(SERVICES)];
    const reads = holdStaleReads(stored);
    stored.loseAnswer('setBounds');
    await matchSize();
    await answered(stored, 1);
    stored.byAnother.place(SECOND, { x: x - group.x, y: y - group.y, width: -1, height: -1 });
    reads.open();
    await readsSettled();
    click(BEFORE);
    drag(SECOND, 8, 6);
    await answered(stored, 2);
    expect(boundsSent(stored.sent[1])).toMatchObject([{ width: -1, height: -1 }]);
    expect(stored.statuses).toEqual([0, 200]);
  });

  it('keeps that size when an Order ▸ behind the Undo is refused, which goes back to what the Undo leaves', async () => {
    const stored = await openWithDefaultSize();
    const answer = stored.holdAnswer('delete');
    click(BEFORE);
    fireEvent.keyDown(host(), { key: 'Delete' });
    await sent(stored, 1);
    // The Match Size waits for the deletion, the Undo for the Match Size, and the Order ▸ for the Undo.
    await matchSize();
    undo();
    await bringToFront(FIRST);
    stored.refuse('reorderComponents');
    const reads = stored.holdReadsWhile(() => stored.statuses.at(-1) === 409);
    answer.open();
    await answered(stored, 4);
    expect(types(stored)).toEqual(['delete', 'setBounds', 'setBounds', 'reorderComponents']);
    await waitFor(() => {
      expect(reads.begun()).toBe(true);
    });
    drag(SECOND, 8, 6);
    await answered(stored, 5);
    expect(boundsSent(stored.sent[4])).toMatchObject([{ width: -1, height: -1 }]);
    reads.open();
  });

  it('is not the only gesture that is built on it: the Connection Router is set again after its Undo', async () => {
    const stored = await openView();
    const manhattan = async () => {
      await choose(FIRST, ['View menu', /^Connection Router/]);
      const routers = await screen.findByRole('menu', { name: 'Connection Router' });
      fireEvent.click(within(routers).getByRole('menuitemradio', { name: 'Manhattan' }));
    };
    await storedAndRead(stored, manhattan);
    await storedUnread(stored, undo);
    await manhattan();
    await waitFor(() => {
      expect(stored.statuses).toEqual([200, 200, 200]);
    });
    expect(stored.sent.at(-1)).toMatchObject({ connectionRouterType: 2 });
  });

  it('is built on the Undo also when a read from before it arrives', async () => {
    const stored = await openView();
    const place = drawnPlace(THIRD);
    // Selected first, so that the read after the drag is the first one that begins after it.
    await select(THIRD);
    const read = await storedUnread(stored, () => {
      drag(THIRD, 700, 0);
    });
    const store = stored.holdStore('reparentComponents');
    undo();
    // The read has the view as the drag left it, as the Undo is not stored yet.
    read.open();
    await readsSettled();
    expect(drawnPlace(THIRD)).toEqual(place);
    drag(THIRD, 8, 6);
    store.open();
    await waitFor(() => {
      expect(stored.statuses).toEqual([200, 200, 200]);
    });
    expect(stored.placeOf(THIRD)).toEqual({ x: place.x + 8, y: place.y + 6 });
  });

  it('that is under way at the Undo ends without a result, as in Archi', async () => {
    const stored = await openView();
    const place = drawnPlace(THIRD);
    await storedAndRead(stored, () => deleteKeeping(SERVICES));
    const at = pointIn(THIRD);
    point('pointerdown', at);
    point('pointermove', { clientX: at.clientX + 100, clientY: at.clientY + 60 });
    await storedAndRead(stored, undo);
    point('pointermove', { clientX: at.clientX + 8, clientY: at.clientY + 6 });
    point('pointerup', { clientX: at.clientX + 8, clientY: at.clientY + 6 });
    await readsSettled();
    expect(types(stored)).toEqual(['compound', 'compound']);
    expect(drawnPlace(THIRD)).toEqual(place);
  });

  it('under way at the Undo of an edit that the view does not show goes on, and is stored', async () => {
    const stored = await openView();
    await storedAndRead(stored, () => {
      paint(SECOND);
    });
    const place = drawnPlace(THIRD);
    const at = pointIn(THIRD);
    point('pointerdown', at);
    point('pointermove', { clientX: at.clientX + 30, clientY: at.clientY + 20 });
    undo();
    await answered(stored, 2);
    point('pointermove', { clientX: at.clientX + 8, clientY: at.clientY + 6 });
    point('pointerup', { clientX: at.clientX + 8, clientY: at.clientY + 6 });
    await answered(stored, 3);
    expect(types(stored)).toEqual(['setFormat', 'setFormat', 'setBounds']);
    expect(stored.placeOf(THIRD)).toEqual({ x: place.x + 8, y: place.y + 6 });
  });

  it('an Undo right after moves by the keys undoes them, although they have not come to rest', async () => {
    const stored = await openView();
    const place = drawnPlace(THIRD);
    await storedAndRead(stored, () => deleteKeeping(SERVICES));
    await select(THIRD);
    fireEvent.keyDown(host(), { key: 'ArrowRight' });
    expect(drawnPlace(THIRD).x).toBeGreaterThan(place.x);
    await storedAndRead(stored, undo);
    expect(types(stored)).toEqual(['compound', 'setBounds', 'setBounds']);
    expect(drawnPlace(THIRD)).toEqual(place);
    expect(stored.containerOf(THIRD)).toBe(LAYERED);
  });

  it('moves by the keys after an Undo that is refused are dropped and counted, although they have not come to rest', async () => {
    const stored = await openView();
    const place = drawnPlace(THIRD);
    await storedAndRead(stored, () => deleteKeeping(SERVICES));
    await select(THIRD);
    stored.refuse('compound');
    const store = stored.holdStore('compound');
    undo();
    fireEvent.keyDown(host(), { key: 'ArrowRight' });
    expect(drawnPlace(THIRD).x).toBeGreaterThan(place.x);
    store.open();
    expect(
      await screen.findByText('The edit of this view after it was not done either.'),
    ).toBeTruthy();
    // They would be stored once they come to rest.
    await keysRest();
    await readsSettled();
    expect(types(stored)).toEqual(['compound', 'compound']);
    expect(stored.placeOf(THIRD)).toEqual(place);
    expect(drawnPlace(THIRD)).toEqual(place);
  });

  it('moves by the keys after an Undo that turns out to have nothing to do are dropped and counted too (#567)', async () => {
    const stored = await openView();
    const place = drawnPlace(THIRD);
    const refusal = await undoWithNothingToDo(stored);
    click(THIRD);
    fireEvent.keyDown(host(), { key: 'ArrowRight' });
    expect(drawnPlace(THIRD).x).toBeGreaterThan(place.x);
    refusal.open();
    expect(
      await screen.findByText('The edit of this view after it was not done either.'),
    ).toBeTruthy();
    // They would be stored once they come to rest.
    await keysRest();
    await readsSettled();
    expect(types(stored)).toEqual(['reparentComponents', 'setFormat']);
    expect(stored.placeOf(THIRD)).toEqual({ x: place.x + 700, y: place.y });
    expect(drawnPlace(THIRD)).toEqual(stored.placeOf(THIRD));
  });

  it('moves by the keys after an Undo are stored when the edit of the Undo is refused', async () => {
    const stored = await openView();
    const place = drawnPlace(THIRD);
    const format = await formatInProperties(stored);
    stored.refuse('setFormat');
    const store = await format();
    undo();
    click(THIRD);
    fireEvent.keyDown(host(), { key: 'ArrowRight' });
    store.open();
    await answered(stored, 2);
    await readsSettled();
    expect(types(stored)).toEqual(['setFormat', 'setBounds']);
    expect(stored.statuses).toEqual([409, 200]);
    expect(stored.placeOf(THIRD).x).toBeGreaterThan(place.x);
    expect(drawnPlace(THIRD)).toEqual(stored.placeOf(THIRD));
  });

  it('an Undo of an own edit that is refused does nothing, and the view shows the edit before that one still (#567)', async () => {
    const stored = await openView();
    const [first, third] = [drawnPlace(FIRST), drawnPlace(THIRD)];
    await storedAndRead(stored, () => {
      drag(THIRD, 8, 6);
    });
    stored.refuse('setBounds');
    const store = stored.holdStore('setBounds');
    drag(FIRST, 20, 10);
    await sent(stored, 2);
    undo();
    expect(drawnPlace(FIRST)).toEqual(first);
    // The scene is that from before the refused drag without a read, so a drag is built on it.
    const reads = stored.holdReads();
    store.open();
    await screen.findByText(/^Move\/Resize was not done/);
    await act(nextTask);
    expect(drawnPlace(FIRST)).toEqual(first);
    expect(drawnPlace(THIRD)).toEqual({ x: third.x + 8, y: third.y + 6 });
    drag(FIRST, 8, 6);
    await answered(stored, 3);
    reads.open();
    await readsSettled();
    expect(stored.statuses).toEqual([200, 409, 200]);
    expect(stored.placeOf(FIRST)).toEqual({ x: first.x + 8, y: first.y + 6 });
    // The next two undo that drag, and the edit before the refused one.
    await storedAndRead(stored, undo);
    await storedAndRead(stored, undo);
    expect(stored.placeOf(FIRST)).toEqual(first);
    expect(stored.placeOf(THIRD)).toEqual(third);
  });

  it('an Undo with nothing to undo leaves the view showing what others change', async () => {
    const stored = await openView();
    const place = drawnPlace(SECOND);
    undo();
    await readsSettled();
    const { x, y } = stored.placeOf(SERVICES);
    stored.byAnother.place(SECOND, { x: place.x - x + 30, y: place.y - y, width: 115, height: 40 });
    act(() => {
      tellChange('setBounds');
    });
    await waitFor(() => {
      expect(drawnPlace(SECOND)).toEqual({ x: place.x + 30, y: place.y });
    });
    expect(stored.sent).toEqual([]);
  });

  it('what an Undo brings back is known by its element once the view has read it, when it is selected before', async () => {
    const stored = await openView();
    await storedAndRead(stored, () => {
      click(CLIENT);
      fireEvent.keyDown(host(), { key: 'Delete' });
    });
    const onScreen = await storedUnread(stored, undo);
    click(CLIENT);
    // Its name is not there to edit yet: the text comes with the read.
    fireEvent.keyDown(host(), { key: 'F2' });
    expect(labelEditor()).toBeNull();
    onScreen.open();
    expect(await screen.findByRole('heading', { name: 'Client (Business Actor)' })).toBeTruthy();
    fireEvent.keyDown(host(), { key: 'F2' });
    expect(labelEditor()?.value).toBe('Client');
  });

  it('what the user selected elsewhere since stays selected, with what is typed there, when the view reads what an Undo brought back', async () => {
    const stored = await openView();
    await storedAndRead(stored, () => {
      click(CLIENT);
      fireEvent.keyDown(host(), { key: 'Delete' });
    });
    const onScreen = await storedUnread(stored, undo);
    click(CLIENT);
    fireEvent.click(row('Application'));
    const name = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Name:' });
    expect(name.value).toBe('Application');
    name.focus();
    fireEvent.change(name, { target: { value: 'Applications' } });
    onScreen.open();
    await readsSettled();
    expect(screen.getByRole('heading', { name: 'Application' })).toBeTruthy();
    expect(name.isConnected).toBe(true);
    expect(name.value).toBe('Applications');
    expect(document.activeElement).toBe(name);
  });
});

describe('a gesture while an Undo waits for its turn (#566)', () => {
  /** Draws a connection from one object to another with a tool of the palette. */
  const connect = (tool: string, from: string, to: string) => {
    fireEvent.click(
      within(screen.getByRole('complementary', { name: 'Palette' })).getByRole('button', {
        name: tool,
      }),
    );
    click(from);
    click(to);
  };
  /** Drops an element of the model tree in the view, outside every object. */
  const dropFromTree = () => {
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
    host().dispatchEvent(event);
  };
  /** Replaces a text that the view shows everywhere in it, and closes the dialog. */
  const replaceAll = async () => {
    fireEvent.keyDown(host(), { key: 'f', ctrlKey: true });
    const dialog = within(await screen.findByRole('dialog', { name: 'Find/Replace' }));
    fireEvent.change(dialog.getByLabelText('Find:'), { target: { value: 'mutation' } });
    fireEvent.change(dialog.getByLabelText('Replace With:'), { target: { value: 'change' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Replace All' }));
    await waitFor(() => {
      expect(notices()).toHaveLength(1);
    });
    act(closeFindReplace);
  };
  /** One gesture for each way in which an edit of a view is asked for. */
  const gestures: readonly (readonly [string, () => void | Promise<void>])[] = [
    [
      'a deletion',
      () => {
        click(THIRD);
        fireEvent.keyDown(host(), { key: 'Delete' });
      },
    ],
    [
      'a resize',
      () => {
        click(THIRD);
        // By the handle at its top left.
        const { x, y } = drawnPlace(THIRD);
        point('pointerdown', { clientX: x, clientY: y });
        point('pointermove', { clientX: x - 20, clientY: y - 10 });
        point('pointerup', { clientX: x - 20, clientY: y - 10 });
      },
    ],
    [
      'Default Size',
      () => choose(THIRD, ['View menu', /^Position/], ['Position', /^Default Size/]),
    ],
    [
      'a paste',
      () => {
        click(THIRD);
        fireEvent.keyDown(host(), { key: 'v', ctrlKey: true });
      },
    ],
    [
      'a connection drawn',
      () => {
        connect('Association relation', FIRST, SECOND);
      },
    ],
    ['a drop from the model tree', dropFromTree],
    ['Delete from View (keep children)', () => deleteKeeping(SERVICES)],
    [
      'Delete from Model',
      () => {
        click(THIRD);
        fireEvent.keyDown(host(), { key: 'Delete', shiftKey: true });
      },
    ],
    [
      'a rename in place',
      () => {
        click(THIRD);
        fireEvent.keyDown(host(), { key: 'F2' });
      },
    ],
    ['a Replace All in the view', replaceAll],
    [
      'Invert Connection Direction',
      () => {
        const at = middleOf(TRIGGERING);
        point('pointerdown', at);
        point('pointerup', at);
        fireEvent.contextMenu(canvas() ?? host(), at);
        fireEvent.click(
          within(screen.getByRole('menu', { name: 'View menu' })).getByRole('menuitem', {
            name: 'Invert Connection Direction',
          }),
        );
      },
    ],
  ];
  it.each(gestures)(
    '%s is not made, with a notice, and nothing of it shows',
    async (_name, make) => {
      // The relationships between any two elements, for a connection drawn and a drop.
      server.use(
        http.get('*/api/models/:modelId/concepts/:conceptId/relations', () =>
          HttpResponse.json({ items: [] }),
        ),
      );
      const stored = await openView();
      // A copy, for the paste.
      click(THIRD);
      fireEvent.keyDown(host(), { key: 'c', ctrlKey: true });
      await readsSettled();
      const answer = stored.holdAnswer('addComponents');
      drawNote();
      await sent(stored, 1);
      await bringToFront(FIRST);
      undo();
      const shown = canvas()?.querySelectorAll('[data-id]').length;
      const third = figure(THIRD)?.outerHTML;
      await make();
      await waitFor(() => {
        expect(notices()).toHaveLength(1);
      });
      expect(notices().join()).toContain('an Undo or a Redo before it still waits for its turn');
      expect(canvas()?.querySelectorAll('[data-id]')).toHaveLength(shown ?? 0);
      expect(figure(THIRD)?.outerHTML).toBe(third);
      answer.open();
      await answered(stored, 3);
      await readsSettled();
      expect(types(stored)).toEqual(['addComponents', 'reorderComponents', 'reorderComponents']);
      expect(screen.queryAllByRole('dialog')).toEqual([]);
    },
  );
});

describe('Order ▸ and Delete from View (keep children) right after an Undo or a Redo (#585)', () => {
  /** What takes a sibling of the first object away, moves it, orders it, or changes it. */
  const steps: readonly (readonly [
    string,
    (stored: StoredView) => Promise<{ readonly start: () => void }>,
    /** The group after Bring to Front of the first object, as Archi has it. */
    readonly string[],
  ])[] = [
    [
      'the Undo of a create',
      async (stored) => {
        await storedAndRead(stored, drawNote);
        return { start: undo };
      },
      [SECOND, THIRD, FIRST],
    ],
    [
      'the Undo of a drag of a sibling',
      async (stored) => {
        await storedAndRead(stored, () => {
          drag(SECOND, 8, 6);
        });
        return { start: undo };
      },
      [SECOND, THIRD, FIRST],
    ],
    [
      'the Redo of a drag of a sibling out of the group',
      async (stored) => {
        await storedAndRead(stored, () => {
          drag(THIRD, 700, 0);
        });
        await storedAndRead(stored, undo);
        return { start: redo };
      },
      [SECOND, FIRST],
    ],
    [
      'the Undo of an Order ▸',
      async (stored) => {
        await storedAndRead(stored, () => bringToFront(SECOND));
        expect(stored.childrenOf(SERVICES)).toEqual([FIRST, THIRD, SECOND]);
        return { start: undo };
      },
      [SECOND, THIRD, FIRST],
    ],
    [
      'the Undo of a format of a sibling',
      async (stored) => {
        await storedAndRead(stored, () => {
          paint(SECOND);
        });
        expect(types(stored)).toEqual(['setFormat']);
        return { start: undo };
      },
      [SECOND, THIRD, FIRST],
    ],
    [
      'the Redo of a delete',
      async (stored) => {
        await storedAndRead(stored, () => {
          click(SECOND);
          fireEvent.keyDown(host(), { key: 'Delete' });
        });
        await storedAndRead(stored, undo);
        return { start: redo };
      },
      [THIRD, FIRST],
    ],
  ];
  it.each(steps)(
    'Order ▸ Bring to Front right after %s is stored, in the order that Archi gives',
    async (_name, prepare, order) => {
      const stored = await openView();
      const { start } = await prepare(stored);
      const onScreen = await storedUnread(stored, start);
      await bringToFront(FIRST);
      onScreen.open();
      await waitFor(() => {
        expect(stored.childrenOf(SERVICES)).toEqual(order);
        expect(stored.statuses).toHaveLength(stored.sent.length);
      });
      expect(types(stored).at(-1)).toBe('reorderComponents');
      expect(stored.statuses).not.toContain(409);
      expect(drawnOf(order)).toEqual(order);
      expect(notices()).toEqual([]);
    },
  );

  it.each(steps)(
    'Delete from View (keep children) right after %s leaves the other children in the view',
    async (_name, prepare, order) => {
      const stored = await openView();
      const { start } = await prepare(stored);
      const onScreen = await storedUnread(stored, start);
      const count = stored.sent.length;
      await deleteKeeping(SERVICES);
      onScreen.open();
      await waitFor(() => {
        expect(stored.childrenOf(LAYERED)).not.toContain(SERVICES);
        expect(stored.statuses).toHaveLength(stored.sent.length);
      });
      // One edit, with the children and the group.
      expect(types(stored).slice(count)).toEqual(['compound']);
      expect(stored.statuses).not.toContain(409);
      expect(order.map((id) => stored.containerOf(id))).toEqual(order.map(() => LAYERED));
      expect(notices()).toEqual([]);
    },
  );

  it('Order ▸ of the object that the Undo takes away sends nothing, and shows no notice', async () => {
    const stored = await openView();
    await storedAndRead(stored, drawNote);
    const note = stored.childrenOf(SERVICES).at(-1) ?? '';
    // The menu of the new object is open when the Undo takes the object away.
    fireEvent.contextMenu(canvas() ?? host(), click(note));
    fireEvent.click(
      within(await screen.findByRole('menu', { name: 'View menu' })).getByRole('menuitem', {
        name: /^Order/,
      }),
    );
    const entry = within(await screen.findByRole('menu', { name: 'Order' })).getByRole('menuitem', {
      name: /^Send to Back/,
    });
    const onScreen = await storedUnread(stored, undo);
    fireEvent.click(entry);
    onScreen.open();
    await readsSettled();
    expect(types(stored)).toEqual(['addComponents', 'delete']);
    expect(notices()).toEqual([]);
  });
});
