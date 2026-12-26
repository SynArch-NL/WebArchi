// @vitest-environment happy-dom

// A gesture right after an Undo or a Redo, before the view has read what it left (#566, #585): the
// view shows at once what the Undo or the Redo leaves of its own edits, so a drag is built on that and
// is stored where it was dropped, and Order ▸ and Delete from View (keep children) are made on the view
// as stored, whatever the step did to the children of the container. Each is held to what the app-api
// stores (`storedView.ts`), and to what Archi's command stack does at once. What an Undo or a Redo that
// brings an object does to Order ▸ is in `addedObjects.test.tsx` (#506), and the touch shell in
// `touchMenus.test.tsx`.

import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, onTestFinished } from 'vitest';

import { painterSourceOf, setPainterSource } from '../src/views/formatPainter.ts';
import * as fixtures from './fixtures/archisurance.ts';
import {
  AFTER,
  BEFORE,
  bringToFront,
  canvas,
  choose,
  click,
  deleteKeeping,
  drag,
  drawnOf,
  drawNote,
  figure,
  FIRST,
  HOLDING,
  host,
  nextTask,
  openView,
  point,
  pointIn,
  PROCESSES,
  redo,
  reopenView,
  SECOND,
  select,
  storedAndRead,
  tellChange,
  THIRD,
  types,
  undo,
  useLayeredView,
} from './layeredView.tsx';
import { readsSettled } from './render.tsx';
import { LAYERED, SERVICES, type StoredView } from './storedView.ts';

/** The editor of a name in place, if it is open. */
const labelEditor = () => screen.queryByRole<HTMLInputElement>('textbox', { name: 'Label' });
/** The object of the element Client, whose details the fixtures have. */
const CLIENT = '4071';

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
/** Asks for an edit, an Undo, or a Redo, and waits until it is stored, and not read. */
const storedUnread = async (stored: StoredView, ask: () => void | Promise<void>) => {
  const read = stored.holdRead();
  await ask();
  await waitFor(() => {
    expect(read.begun()).toBe(true);
  });
  return read;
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
    const answer = moment === 'under way' ? stored.holdAnswer(sends) : undefined;
    const sent = stored.sent.length;
    const onScreen = stored.holdRead();
    (step === 'Undo' ? undo : redo)();
    // The view shows at once what it leaves, as Archi does.
    const place = step === 'Undo' ? before : after;
    expect(drawnPlace(object)).toEqual(place);
    await waitFor(() => {
      expect(answer === undefined ? onScreen.begun() : stored.sent.length > sent).toBe(true);
    });
    drag(object, 8, 6);
    const dropped = { x: place.x + 8, y: place.y + 6 };
    expect(drawnPlace(object)).toEqual(dropped);
    answer?.open();
    await waitFor(() => {
      expect(types(stored).slice(sent + 1)).toEqual(['setBounds']);
      expect(stored.statuses).toHaveLength(stored.sent.length);
    });
    expect(stored.placeOf(object)).toEqual(dropped);
    expect(stored.containerOf(object)).toBe(step === 'Undo' ? kind.before : kind.after);
    expect(stored.statuses).not.toContain(409);
    onScreen.open();
    await nextTask();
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
    const onScreen = stored.holdRead();
    undo();
    expect(drawnPlace(THIRD)).toEqual(place);
    drag(THIRD, 8, 6);
    drag(FIRST, 8, 6);
    store.open();
    await screen.findByText('The 2 edits of this view after it were not done either.');
    expect(await screen.findByText(/^Undo Move\/Resize was not possible/)).toBeTruthy();
    expect(drawnPlace(THIRD)).toEqual({ x: place.x + 700, y: place.y });
    onScreen.open();
    await nextTask();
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
    await nextTask();
    expect(types(stored)).toEqual(['reparentComponents', 'reparentComponents']);
    onScreen.open();
    await readsSettled();
    expect(drawnPlace(THIRD)).toEqual(stored.placeOf(THIRD));
    await storedAndRead(stored, () => {
      drag(THIRD, 8, 6);
    });
    expect(stored.statuses).not.toContain(409);
    expect(stored.containerOf(THIRD)).toBe(SERVICES);
  });

  it('is dropped, with a notice, when the edit before the Undo is refused, so that it undoes another', async () => {
    const stored = await openView();
    const place = drawnPlace(THIRD);
    await storedAndRead(stored, () => {
      drag(THIRD, 700, 0);
    });
    // A format, which the view does not show at once, and which the Properties send.
    click(SERVICES);
    fireEvent.click(await screen.findByRole('tab', { name: 'Appearance' }));
    const width = await screen.findByRole('combobox', { name: 'Line Width' });
    await readsSettled();
    stored.refuse('setFormat');
    const store = stored.holdStore('setFormat');
    fireEvent.change(width, { target: { value: '3' } });
    await waitFor(() => {
      expect(types(stored).at(-1)).toBe('setFormat');
    });
    const undone = stored.holdStore('reparentComponents');
    undo();
    // The Undo is expected to be of the format, so the view shows the drag out of the group still.
    expect(drawnPlace(THIRD)).toEqual({ x: place.x + 700, y: place.y });
    const second = drawnPlace(SECOND);
    drag(THIRD, 8, 6);
    drag(SECOND, 8, 6);
    store.open();
    await screen.findByText('The 2 edits of this view after it were not done either.');
    // It undoes the drag out of the group, and the view shows that, and neither of the two drags.
    expect(drawnPlace(THIRD)).toEqual(place);
    expect(drawnPlace(SECOND)).toEqual(second);
    const onScreen = stored.holdRead();
    drag(THIRD, 8, 6);
    undone.open();
    await waitFor(() => {
      expect(stored.statuses).toEqual([200, 409, 200, 200]);
    });
    await waitFor(() => {
      expect(onScreen.begun()).toBe(true);
    });
    expect(drawnPlace(THIRD)).toEqual({ x: place.x + 8, y: place.y + 6 });
    expect(drawnPlace(SECOND)).toEqual(second);
    expect(types(stored)).toEqual([
      'reparentComponents',
      'setFormat',
      'reparentComponents',
      'setBounds',
    ]);
    expect(stored.containerOf(THIRD)).toBe(SERVICES);
    expect(stored.placeOf(THIRD)).toEqual({ x: place.x + 8, y: place.y + 6 });
  });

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

  it('keeps the default size that the Undo of Match Size gives back', async () => {
    const stored = await openView();
    const { x, y } = drawnPlace(SERVICES);
    const at = drawnPlace(SECOND);
    stored.byAnother.place(SECOND, { x: at.x - x, y: at.y - y, width: -1, height: -1 });
    act(() => {
      tellChange('setBounds');
    });
    await readsSettled();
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
    await waitFor(() => {
      expect(types(stored)).toEqual(['setBounds']);
    });
    undo();
    click(BEFORE);
    drag(SECOND, 8, 6);
    await waitFor(() => {
      expect(stored.statuses).toEqual([200, 200, 200]);
    });
    expect(stored.sent[2]).toMatchObject({
      changes: [{ target: { id: SECOND }, bounds: { width: -1, height: -1 } }],
    });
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

  it('asked for before the Undo and refused after it goes back to what the Undo leaves', async () => {
    const stored = await openView();
    const place = drawnPlace(BEFORE);
    const answer = stored.holdAnswer('delete');
    click(THIRD);
    fireEvent.keyDown(host(), { key: 'Delete' });
    await waitFor(() => {
      expect(types(stored)).toEqual(['delete']);
    });
    // The drag waits for the delete's answer, and the Undo overtakes it (#567).
    drag(BEFORE, 0, 12);
    await nextTask();
    undo();
    expect(figure(THIRD)).not.toBeNull();
    stored.refuse('setBounds');
    const reads = stored.holdReads();
    answer.open();
    expect(await screen.findByText(/^Move\/Resize was not done/)).toBeTruthy();
    expect(types(stored)).toEqual(['delete', 'restore', 'setBounds']);
    expect(drawnPlace(BEFORE)).toEqual(place);
    expect(figure(THIRD)).not.toBeNull();
    reads.open();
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
    await nextTask();
    expect(types(stored)).toEqual(['compound', 'compound']);
    expect(drawnPlace(THIRD)).toEqual(place);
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
        const palette = within(screen.getByRole('complementary', { name: 'Palette' }));
        fireEvent.click(palette.getByRole('button', { name: /^Format Painter/ }));
        await storedAndRead(stored, () => {
          click(SECOND);
        });
        expect(types(stored)).toEqual(['setFormat']);
        fireEvent.click(palette.getByRole('button', { name: /^Select/ }));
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
      await storedUnread(stored, start);
      await bringToFront(FIRST);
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
      await storedUnread(stored, start);
      await deleteKeeping(SERVICES);
      await waitFor(() => {
        expect(stored.childrenOf(LAYERED)).not.toContain(SERVICES);
        expect(stored.statuses).toHaveLength(stored.sent.length);
      });
      expect(stored.statuses).not.toContain(409);
      expect(order.map((id) => stored.containerOf(id))).toEqual(order.map(() => LAYERED));
      expect(stored.sent.length).toBe(types(stored).length);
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
